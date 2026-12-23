// The worker that converts pages, three seconds late, as on a busy machine.
await Bun.sleep(3000);

await import("../conversion-worker.ts");
