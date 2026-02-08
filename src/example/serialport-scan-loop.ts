import { SerialPort } from "serialport";
import { ChameleonUltra } from "../ChameleonUltra";
import Debug from "../plugin/Debug";
import SerialPortAdapter from "../plugin/SerialPortAdapter";
import { DeviceMode } from "../enums";

async function findChameleonPort(): Promise<string> {
  const ports = await SerialPort.list();
  const device = ports.find(
    (p) => p.vendorId === "6868" && p.productId === "8686",
  );
  if (device?.path) return device.path;
  throw new Error(
    `device not found. available ports: ${ports.map((p) => p.path).join(", ")}`,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const ultra = new ChameleonUltra();
  await ultra.use(new Debug());

  const portPath = process.env.CU_PORT ?? (await findChameleonPort());
  const baudRate = process.env.CU_BAUD ? Number(process.env.CU_BAUD) : 115200;

  await ultra.use(new SerialPortAdapter(), { path: portPath, baudRate });

  console.log(`port: ${portPath} @ ${baudRate}`);
  console.log(
    `version: ${await ultra.cmdGetAppVersion()} (${await ultra.cmdGetGitVersion()})`,
  );

  // Make sure in READER mode for scanning
  await ultra.cmdChangeDeviceMode(DeviceMode.READER);

  let running = true;
  process.on("SIGINT", () => {
    running = false;
  });

  console.log("scan loop started (Ctrl+C to stop)");
  while (running) {
    try {
      const cards = await ultra.cmdHf14aScan();
      if (cards.length > 0) {
        for (const card of cards) {
          console.log(`uid: ${card.uid.toString("hex")}`);
        }
      } else {
        console.log("no card");
      }
    } catch (err) {
      console.error("scan error:", err);
    }

    await sleep(300);
  }

  await ultra.disconnect();
  console.log("stopped");
}

// Example:
// CU_PORT=/dev/tty.usbmodem0000000000001 npx tsx src/example/serialport-scan-loop.ts
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
