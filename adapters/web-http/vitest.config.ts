import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The tests reach servers of their own, not the machine's proxy. Bun reads NO_PROXY as it starts, so a test can't unset it.
    env: {
      HTTP_PROXY: "",
      http_proxy: "",
      HTTPS_PROXY: "",
      https_proxy: "",
      NO_PROXY: "",
      no_proxy: "",
    },
  },
});
