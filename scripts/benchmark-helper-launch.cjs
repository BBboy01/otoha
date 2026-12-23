const { spawnSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");

const helperPath = process.argv[2];
if (!helperPath) throw new Error("Pass the packaged otoha-helper executable path.");

const args = [
  "--list-subtitles-json",
  JSON.stringify({
    mediaPath: "/tmp/otoha-benchmark.mkv",
    outputDirectoryPath: "/tmp/otoha-benchmark-subs",
  }),
];

function launch() {
  const result = spawnSync(helperPath, args, { encoding: "utf8", timeout: 15_000 });
  if (result.status !== 0) throw new Error(result.stderr || String(result.error));
}

for (let index = 0; index < 5; index++) launch();

const samples = [];
for (let index = 0; index < 20; index++) {
  const start = performance.now();
  launch();
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);

console.log(JSON.stringify({
  runs: samples.length,
  medianMs: +samples[Math.floor(samples.length / 2)].toFixed(2),
  p95Ms: +samples[Math.ceil(samples.length * 0.95) - 1].toFixed(2),
}, null, 2));
