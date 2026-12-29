import { createParser, parseAsString, parseAsStringLiteral } from "nuqs";
import { normalizeNotificationFilter } from "@/lib/notification-filters";

export const homeFilterParsers = {
  category: parseAsString,
  sort: parseAsStringLiteral(["recommended", "newest", "active"] as const)
    .withDefault("recommended"),
  status: parseAsStringLiteral(["RECRUITING", "CLOSED", "FINISHED"] as const),
};

export const searchQueryParser = parseAsString.withDefault("");

export const searchTabParser = parseAsStringLiteral(["moments", "threads", "posts", "users"] as const)
  .withDefault("threads")
  .withOptions({ shallow: true, history: "replace" });

export function searchHref(pathname: string) {
  return pathname === "/moments" || pathname.startsWith("/moments/") ? "/search?tab=moments" : "/search";
}

export const notificationTypeParser = createParser({
  parse: normalizeNotificationFilter,
  serialize: (value) => value,
});
