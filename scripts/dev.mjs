// Starts the server and the screens together. Development data stays outside the project.
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
const env = { ...process.env, AROGYA_DATA_DIR: process.env.AROGYA_DATA_DIR || join(homedir(), "ArogyaDev") };
const run = (file, args) => spawn(process.execPath, [file, ...args], { stdio: "inherit", env });
const all = [run("node_modules/tsx/dist/cli.mjs", ["watch", "server/src/index.ts"]), run("node_modules/vite/bin/vite.js", [])];
console.log("Open http://localhost:5180 for development. Data: " + env.AROGYA_DATA_DIR);
const stop = () => { all.forEach((p) => p.kill()); process.exit(); };
all.forEach((p) => p.on("exit", stop)); process.on("SIGINT", stop);
