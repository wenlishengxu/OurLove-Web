import { makeLoginHandler } from './handler.ts'

Deno.serve(makeLoginHandler((key) => Deno.env.get(key)))
