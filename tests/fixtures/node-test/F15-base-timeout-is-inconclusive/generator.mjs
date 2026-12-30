import { fixtures } from '../../corpus.mjs'

const fixture = fixtures.find((entry) => entry.id === "F15")

export async function run() {
  return fixture.run()
}
