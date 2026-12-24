/**
 * @jest-environment node
 *
 * Needs a disposable Redis >= 7.2 with AOF: CONTENT_TEST_REDIS_URL=redis://127.0.0.1:6399
 */
import Redis from "ioredis"
import type { ContentState } from "src/libs/content/types"
import { closeContentReader, readCachedContent, withContentLock } from "src/libs/content/storage"

const url = process.env.CONTENT_TEST_REDIS_URL
const suite = url ? describe : describe.skip
const PREFIX = "content:{storage-test}:v1"

const state = (revision: number): ContentState => ({
  version: 1, revision, initialized: true, lastReconciledAt: 0, lastFullAt: 0,
  entries: {}, pending: {}, events: {}, effects: [], notifications: [],
})
const save = (next: ContentState) => withContentLock((_load, write) => write(next))

suite("cached content reads", () => {
  let admin: Redis

  beforeAll(() => {
    process.env.CONTENT_REDIS_URL = url
    process.env.CONTENT_NAMESPACE = "storage-test"
    admin = new Redis(url!)
  })
  beforeEach(async () => {
    closeContentReader()
    await admin.del(`${PREFIX}:state`, `${PREFIX}:tag`, `${PREFIX}:lock`)
  })
  afterEach(() => jest.restoreAllMocks())
  afterAll(async () => { closeContentReader(); await admin.quit() })

  it("reuses the parsed state until a save, then returns the new one", async () => {
    await save(state(1))
    const first = await readCachedContent()
    expect(first?.revision).toBe(1)
    expect(await readCachedContent()).toBe(first)
    // Same revision, different content: the tag, not the revision, invalidates.
    await save({ ...state(1), lastFullAt: 7 })
    expect((await readCachedContent())?.lastFullAt).toBe(7)
  })

  it("never caches state that has no tag", async () => {
    await admin.set(`${PREFIX}:state`, JSON.stringify(state(1)))
    expect((await readCachedContent())?.revision).toBe(1)
    await admin.set(`${PREFIX}:state`, JSON.stringify(state(2)))
    expect((await readCachedContent())?.revision).toBe(2)
  })

  it("returns null for a missing baseline and rejects corrupt state", async () => {
    expect(await readCachedContent()).toBeNull()
    await admin.set(`${PREFIX}:state`, "{}")
    await expect(readCachedContent()).rejects.toThrow(/corrupt/)
  })

  it("serves the verified state only briefly while Redis reads fail", async () => {
    await save(state(3))
    await readCachedContent()
    jest.spyOn(console, "warn").mockImplementation(() => undefined)
    jest.spyOn(Redis.prototype, "get").mockRejectedValue(new Error("Command timed out"))
    expect((await readCachedContent())?.revision).toBe(3)
    const now = Date.now()
    jest.spyOn(Date, "now").mockReturnValue(now + 6 * 60_000)
    await expect(readCachedContent()).rejects.toThrow("Command timed out")
  })
})
