// Projects can change the route and controls without changing the runner.
// Change the dataset key when the data or interaction changes.
export const scenario = {
  dataset: "component-library-v1",
  path: "/components",
  row: "main > section[aria-label]",
  target: 'section[aria-label="RetainedFoldPanel"]',
  trigger: "button[aria-expanded]",
  scroll: "html",
  threshold: 0.2,
};
