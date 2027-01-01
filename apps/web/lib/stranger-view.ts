// What the example app in examples/release-gate answers somebody who isn't
// signed in, with its check in place and with it taken out. Copied from real
// answers, and stranger-view.test.ts asks the app again and compares.

export const STRANGER_VIEW = {
  request: "GET /api/notes",
  before: { status: 401, body: '{"error":"sign in first"}' },
  after: { status: 200, body: '[{"id":1,"text":"a made-up note"}]' },
};
