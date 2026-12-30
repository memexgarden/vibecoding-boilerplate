// Node --test custom reporter that streams per-file pass/fail JSONL events so
// incremental script test runs record only verified passes and never keep an
// old pass for a failed file.
export default async function* nodeTestResultsReporter(source) {
  for await (const event of source) {
    if (event.type === "test:pass" || event.type === "test:fail") {
      yield `${JSON.stringify({
        type: event.type === "test:pass" ? "pass" : "fail",
        file: event.data?.file ?? "",
        nesting: event.data?.nesting ?? 0,
      })}\n`;
    }
  }
}
