import { scrape17TrackNumbers, closeTrackingBrowser } from '../src/server/tracking-scrape.ts'

const nums = ['1Z9481940390887153', '1Z9481940390887151']
const results = await scrape17TrackNumbers(nums)
for (const [number, parsed] of results) {
  console.log(number, parsed)
}
await closeTrackingBrowser()
