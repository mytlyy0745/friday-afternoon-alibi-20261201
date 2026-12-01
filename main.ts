// The Friday Afternoon Alibi — entry publisher.
//
// What this program does: it takes the one-line alibi stored in
// entry.txt next to this file, makes sure it fits the bounty gate
// (UTF-8, between 1 and 160 characters, one line, more than just
// spaces), and drops an exact byte-for-byte copy at the grader's
// output location. Nothing about the line is changed on the way.
//
// If entry.txt cannot be found, the program says so and stops with
// a non-zero exit code instead of writing anything.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const UPPER_LIMIT = 160;
const LOWER_LIMIT = 1;

function scriptDir() {
  return dirname(fileURLToPath(import.meta.url));
}

function destinationDir() {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  return fromEnv && fromEnv.length > 0 ? fromEnv : "/output";
}

// Read the shipped line as raw bytes. Keeping bytes (not text) from
// the very start means the copy we hand over can never drift through
// an encoding round-trip.
function loadEntryBytes(path) {
  if (!existsSync(path)) {
    return { ok: false, reason: `no entry file at ${path}` };
  }
  try {
    return { ok: true, bytes: readFileSync(path) };
  } catch (err) {
    return { ok: false, reason: `could not read ${path}: ${err.message}` };
  }
}

// Turn bytes into the text the gate is judged on. A file that is not
// genuine UTF-8 is rejected here: decoding then re-encoding must give
// back exactly the bytes we started with, or something was lost.
function decodeEntry(bytes) {
  const text = bytes.toString("utf8");
  const roundTrip = Buffer.from(text, "utf8");
  if (!roundTrip.equals(bytes)) {
    return { ok: false, reason: "entry.txt is not valid UTF-8" };
  }
  return { ok: true, text };
}

// The gate, checked in order. The trailing line ending (if any)
// belongs to the file on disk, not to the line, so it is peeled off
// before the checks and the untouched bytes are what get written
// later. A line may also not smuggle in invisible control characters:
// only ordinary printable text and spaces are allowed.
function checkGate(text) {
  let body = text;
  if (body.endsWith("\r\n")) body = body.slice(0, -2);
  else if (body.endsWith("\n") || body.endsWith("\r")) body = body.slice(0, -1);
  const size = Array.from(body).length;

  if (size < LOWER_LIMIT || size > UPPER_LIMIT) {
    return {
      ok: false,
      reason: `entry is ${size} characters, the gate allows ${LOWER_LIMIT} to ${UPPER_LIMIT}`,
    };
  }
  if (body.trim() === "") {
    return { ok: false, reason: "entry is blank apart from whitespace" };
  }
  if (body.includes("\n") || body.includes("\r")) {
    return { ok: false, reason: "entry must fit on a single line" };
  }
  for (const ch of body) {
    const code = ch.codePointAt(0);
    if (code < 0x20 && ch !== "\t") {
      return {
        ok: false,
        reason: `entry contains a control character (U+${code.toString(16).padStart(4, "0")})`,
      };
    }
  }
  return { ok: true, size };
}

function fingerprint(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

// Write the bytes out and prove the copy is faithful by comparing
// fingerprints of what went in and what landed on disk.
function publish(bytes, dir, target) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(target, bytes);
  const onDisk = readFileSync(target);
  if (fingerprint(onDisk) !== fingerprint(bytes)) {
    return { ok: false, reason: "written file does not match entry.txt" };
  }
  return { ok: true };
}

function abort(reason) {
  console.error(`alibi: ${reason}`);
  process.exit(1);
}

function main() {
  const source = join(scriptDir(), "entry.txt");
  const outDir = destinationDir();
  const target = join(outDir, "entry.txt");

  const loaded = loadEntryBytes(source);
  if (!loaded.ok) abort(loaded.reason);

  const decoded = decodeEntry(loaded.bytes);
  if (!decoded.ok) abort(decoded.reason);

  const gated = checkGate(decoded.text);
  if (!gated.ok) abort(gated.reason);

  const done = publish(loaded.bytes, outDir, target);
  if (!done.ok) abort(done.reason);

  console.log(
    `alibi: wrote ${loaded.bytes.length} bytes (${gated.size} characters) to ${target}`,
  );
}

main();
