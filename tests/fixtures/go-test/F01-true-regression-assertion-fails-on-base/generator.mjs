import { runAdapterFixture } from '../../../helpers/adapter-fixtures.mjs'

export async function run() {
  return runAdapterFixture("go-test", "F01")
}
