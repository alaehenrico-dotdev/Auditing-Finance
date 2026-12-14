import { describe, expect, it } from "vitest";
import { deviceLabel } from "./sessions.js";

const UA = {
  chromeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  edgeWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
  chromeAndroid: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  safariIphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  firefoxMac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:127.0) Gecko/20100101 Firefox/127.0",
};

describe("deviceLabel", () => {
  it("names the browser and the system", () => {
    expect(deviceLabel(UA.chromeWin)).toBe("Chrome on Windows");
    expect(deviceLabel(UA.edgeWin)).toBe("Edge on Windows");
    expect(deviceLabel(UA.chromeAndroid)).toBe("Chrome on Android");
    expect(deviceLabel(UA.safariIphone)).toBe("Safari on iOS");
    expect(deviceLabel(UA.firefoxMac)).toBe("Firefox on macOS");
  });
  it("falls back when the User-Agent is empty or unknown", () => {
    expect(deviceLabel("")).toBe("Browser");
    expect(deviceLabel("curl/8.0")).toBe("Browser");
  });
});
