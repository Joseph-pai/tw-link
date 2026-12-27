import { createControlPlaneServer } from "./server.ts";

const port = Number(process.env.PORT ?? 8787);
const server = createControlPlaneServer();

server.listen(port, () => {
  console.log(`TaiwanLink Control Plane listening on http://localhost:${port}`);
});
