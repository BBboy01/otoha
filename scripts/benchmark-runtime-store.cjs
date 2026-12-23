const { performance } = require("node:perf_hooks");
const { createRuntimeStore } = require("../plugin/runtime-store");

const eventCount = 5_000;
const runs = 7;
const results = [];

for (const subtitleCount of [10, 1_000]) {
  const samples = [];
  for (let run = 0; run < runs; run++) {
    const store = createRuntimeStore({
      subtitleLibrary: {
        files: Array.from({ length: subtitleCount }, (_, index) => ({
          path: `/synthetic/${index}.ass`,
          alias: `Subtitle ${index}`,
        })),
      },
      job: { progress: 0 },
    });
    const start = performance.now();
    for (let index = 0; index < eventCount; index++) {
      store.setState((state) => ({
        ...state,
        job: { ...state.job, progress: index / eventCount },
      }));
    }
    samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  results.push({
    subtitleCount,
    eventCount,
    medianMs: +samples[Math.floor(samples.length / 2)].toFixed(2),
  });
}

console.log(JSON.stringify({ runs, results }, null, 2));
