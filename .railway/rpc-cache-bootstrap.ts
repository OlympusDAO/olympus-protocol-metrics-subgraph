import { defineRailway } from "railway/iac";
import defineInfrastructure from "./railway.ts";

export const partial = "rpc-cache-bootstrap";

export default defineRailway(async (context, resolve) => {
  const project = await defineInfrastructure(context, resolve);
  const addresses = new Set([
    "service.rpc-cache",
    "service.rpc-cache-postgres",
    "volume.rpc-cache-postgres-volume",
  ]);
  const resources = project.resources?.flat().filter(({ address }) => addresses.has(address));
  if (resources?.length !== addresses.size) throw new Error("Incomplete RPC cache definition");
  return { ...project, resources };
});
