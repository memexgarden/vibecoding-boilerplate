// Node --test custom reporter that streams each failed test and the summary of
// each finished file as JSONL, so incremental script test runs record only
// verified passes and never keep an old pass for a failed file.
export default async function* nodeTestResultsReporter(source) {
  for await (const event of source) {
    if (event.type === "test:summary" || event.type === "test:fail") {
      yield `${JSON.stringify({
        type: event.type === "test:summary" ? "summary" : "fail",
        file: event.data?.file ?? "",
        success: event.data?.success ?? false,
      })}\n`;
    }
  }
}
