import { makeGardenHandler } from './handler.ts'
declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void }
Deno.serve(
  makeGardenHandler(
    (key) => Deno.env.get(key),
    fetch,
    (task) => EdgeRuntime.waitUntil(task),
  ),
)
