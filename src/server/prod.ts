import path from 'node:path'
import { startWebServer } from './index'

const dataDir = process.env.BB_DATA_DIR || path.join(process.cwd(), '.data', 'web')
const port = Number(process.env.PORT || 3847)

void startWebServer({
  dataDir,
  port,
  staticDir: path.join(process.cwd(), 'dist', 'web')
})
