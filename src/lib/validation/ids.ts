import { z } from "zod";

/**
 * Database record id. Any 8-4-4-4-12 hex string, as Postgres `uuid` accepts:
 * demo rows get deterministic ids from `demo_remap()` (md5-based), which are
 * valid Postgres uuids but not RFC 9562 version/variant compliant, so the
 * stricter `z.uuid()` would reject them.
 */
export const recordId = z.guid();
