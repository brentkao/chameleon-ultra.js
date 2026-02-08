import { SerialPort } from 'serialport'
import { ChameleonUltra } from '../ChameleonUltra'
import Debug from '../plugin/Debug'
import SerialPortAdapter from '../plugin/SerialPortAdapter'

async function findChameleonPort (): Promise<string> {
  const ports = await SerialPort.list()
  const device = ports.find(p => p.vendorId === '6868' && p.productId === '8686')
  if (device?.path) return device.path
  throw new Error(`device not found. available ports: ${ports.map(p => p.path).join(', ')}`)
}

async function main (): Promise<void> {
  const ultra = new ChameleonUltra()
  await ultra.use(new Debug())

  const portPath = process.env.CU_PORT ?? await findChameleonPort()
  const baudRate = process.env.CU_BAUD ? Number(process.env.CU_BAUD) : 115200

  await ultra.use(new SerialPortAdapter(), { path: portPath, baudRate })

  console.log(`port: ${portPath} @ ${baudRate}`)
  console.log(`version: ${await ultra.cmdGetAppVersion()} (${await ultra.cmdGetGitVersion()})`)
  process.exit(0)
}

// Example:
// CU_PORT=/dev/tty.usbmodem0000000000001 npx tsx src/example/serialport-node.ts
main().catch(err => {
  console.error(err)
  process.exit(1)
})
