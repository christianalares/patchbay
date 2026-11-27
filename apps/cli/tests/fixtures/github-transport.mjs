const upstream = process.env.PATCHBAY_TEST_GITHUB_ORIGIN;
const transport = globalThis.fetch;

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (
    (url.origin === "https://github.com" &&
      url.pathname === "/login/oauth/access_token") ||
    (url.origin === "https://api.github.com" &&
      ["/user", "/user/emails"].includes(url.pathname))
  ) {
    return transport(
      new Request(new URL(url.pathname + url.search, upstream), request),
    );
  }
  if (["https://github.com", "https://api.github.com"].includes(url.origin)) {
    throw new Error("The GitHub fixture received an unexpected endpoint.");
  }
  return transport(request);
};
