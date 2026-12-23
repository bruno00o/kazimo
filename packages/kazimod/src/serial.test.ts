/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { drainSerialInput, runWithin, serialDevicePath, serialPortSettings } from "./serial";

const BAUD_RATE = 115200;

function queuedReads(chunks: number[]) {
  const queue = [...chunks];
  let reads = 0;
  return {
    readCount: () => reads,
    read: async () => {
      reads += 1;
      return queue.shift() ?? 0;
    },
  };
}

describe("serialDevicePath", () => {
  test("uses the callout device on macOS so opening never waits on carrier", () => {
    expect(serialDevicePath("/dev/tty.usbmodem14201", "darwin")).toBe("/dev/cu.usbmodem14201");
    expect(serialDevicePath("/dev/tty.usbserial-2140", "darwin")).toBe("/dev/cu.usbserial-2140");
    expect(serialDevicePath("/dev/cu.usbserial-2140", "darwin")).toBe("/dev/cu.usbserial-2140");
  });

  test("leaves linux device paths alone", () => {
    expect(serialDevicePath("/dev/ttyACM0", "linux")).toBe("/dev/ttyACM0");
    expect(serialDevicePath("/dev/ttyUSB0", "linux")).toBe("/dev/ttyUSB0");
    expect(serialDevicePath("/dev/serial/by-id/usb-Prolific_PL2303", "linux")).toBe(
      "/dev/serial/by-id/usb-Prolific_PL2303",
    );
  });
});

describe("serialPortSettings", () => {
  test("picks the platform flag and asks for raw reads that time out", () => {
    expect(serialPortSettings("/dev/cu.usbmodem1", "darwin", BAUD_RATE).slice(0, 4)).toEqual([
      "stty",
      "-f",
      "/dev/cu.usbmodem1",
      "115200",
    ]);
    expect(serialPortSettings("/dev/ttyUSB0", "linux", BAUD_RATE).slice(0, 4)).toEqual([
      "stty",
      "-F",
      "/dev/ttyUSB0",
      "115200",
    ]);
    const settings = serialPortSettings("/dev/ttyACM0", "linux", BAUD_RATE);
    expect(settings).toContain("raw");
    expect(settings).toContain("-echo");
    expect(settings.slice(-5)).toEqual(["min", "0", "time", "1", "-drain"]);
  });

  test("never waits for unsent bytes on linux, where a paused port would hold it forever", () => {
    expect(serialPortSettings("/dev/ttyUSB0", "linux", BAUD_RATE)).toContain("-drain");
    expect(serialPortSettings("/dev/cu.usbserial-1", "darwin", BAUD_RATE)).not.toContain("-drain");
  });
});

describe("runWithin", () => {
  test("gives up on a command that never returns", async () => {
    const started = performance.now();
    await expect(runWithin(["sleep", "20"], 50)).rejects.toThrow("sleep stopped by SIGKILL");
    expect(performance.now() - started).toBeLessThan(5000);
  });

  test("passes on what the command complained about", async () => {
    await expect(runWithin(["sh", "-c", "echo no such port >&2; exit 1"], 5000)).rejects.toThrow(
      "no such port",
    );
  });

  test("returns once the command succeeded", async () => {
    await expect(runWithin(["true"], 5000)).resolves.toBeUndefined();
  });
});

describe("drainSerialInput", () => {
  test("swallows everything the port buffered while nobody was reading", async () => {
    const port = queuedReads([40, 20]);
    const dropped = await Effect.runPromise(drainSerialInput(port.read, (cause) => cause));
    expect(dropped).toBe(60);
    expect(port.readCount()).toBe(3);
  });

  test("returns at once on a quiet port", async () => {
    const port = queuedReads([]);
    expect(await Effect.runPromise(drainSerialInput(port.read, (cause) => cause))).toBe(0);
    expect(port.readCount()).toBe(1);
  });

  test("fails with the caller's error when the device vanished", async () => {
    const vanished = () => Promise.reject(new Error("ENXIO"));
    const outcome = await Effect.runPromise(
      Effect.flip(drainSerialInput(vanished, (cause) => ({ tag: "gone", cause }))),
    );
    expect(outcome.tag).toBe("gone");
  });
});
