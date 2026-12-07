package erpc

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

// Probe historical state near the beginning of each indexed range.
var releaseProbeBlocks = map[int]int{
	1: 12000000, 137: 23000000, 250: 37320000, 4663: 65044796,
	8453: 13204827, 42161: 10950000, 80094: 799194,
}

var releaseProbe = struct {
	sync.Mutex
	ready bool
}{}

var balanceQuantity = regexp.MustCompile(`^0x(0|[1-9a-fA-F][0-9a-fA-F]*)$`)

func (s *HttpServer) handleReleaseHealth(w http.ResponseWriter) {
	if s.draining.Load() || !releaseProbe.TryLock() {
		http.Error(w, "cache deployment not ready", http.StatusServiceUnavailable)
		return
	}
	defer releaseProbe.Unlock()
	if !releaseProbe.ready {
		client := http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		}}
		checks := make(chan bool, len(releaseProbeBlocks)+1)
		go func() { checks <- probeCacheDatabase() }()
		for chain, block := range releaseProbeBlocks {
			go func() { checks <- probeHistoricalBalance(&client, chain, block) }()
		}
		ready := true
		for range cap(checks) {
			if !<-checks {
				ready = false
			}
		}
		if !ready {
			http.Error(w, "cache database or historical RPC check failed", http.StatusServiceUnavailable)
			return
		}
		releaseProbe.ready = true
	}
	w.WriteHeader(http.StatusNoContent)
}

func probeCacheDatabase() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	connection, err := pgx.Connect(ctx, strings.TrimSpace(os.Getenv("RPC_CACHE_DATABASE_URL")))
	if err != nil {
		return false
	}
	defer connection.Close(ctx)
	var writable bool
	err = connection.QueryRow(ctx, `SELECT current_setting('transaction_read_only') = 'off'
		AND has_table_privilege('rpc_cache', 'SELECT')
		AND has_table_privilege('rpc_cache', 'INSERT') AND has_table_privilege('rpc_cache', 'UPDATE')`).Scan(&writable)
	return err == nil && writable
}

func probeHistoricalBalance(client *http.Client, chain, block int) bool {
	url := fmt.Sprintf("http://[::1]:4000/metrics/evm/%d", chain)
	body := fmt.Sprintf(`{"jsonrpc":"2.0","id":1,"method":"eth_getBalance","params":["0x000000000000000000000000000000000000dEaD","0x%x"]}`, block)
	req, err := http.NewRequest(http.MethodPost, url, strings.NewReader(body))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-ERPC-Skip-Cache-Read", "true")
	response, err := client.Do(req)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	var reply struct {
		JSONRPC string          `json:"jsonrpc"`
		ID      int             `json:"id"`
		Result  string          `json:"result"`
		Error   json.RawMessage `json:"error"`
	}
	return response.StatusCode == http.StatusOK &&
		json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&reply) == nil &&
		reply.JSONRPC == "2.0" && reply.ID == 1 && len(reply.Error) == 0 && balanceQuantity.MatchString(reply.Result)
}
