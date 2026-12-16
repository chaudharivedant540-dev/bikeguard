import { createServerFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { hardware } from "./schema";
const input = z.object({ deviceId: hardware });
export const issueDeviceToken = createServerFn({ method: "POST" })
  .validator(input)
  .handler(async ({ data }) =>
    (await import("./console.server")).tokenAction(
      getCookie("bg") || "",
      data.deviceId,
      false,
    ),
  );
export const revokeDeviceToken = createServerFn({ method: "POST" })
  .validator(input)
  .handler(async ({ data }) =>
    (await import("./console.server")).tokenAction(
      getCookie("bg") || "",
      data.deviceId,
      true,
    ),
  );
