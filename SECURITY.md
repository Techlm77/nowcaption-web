# Security

## Which version is supported

The one at [web.nowcaption.co.uk](https://web.nowcaption.co.uk/), which is always the newest. Reload the page first, as
your browser may still have an older copy.

## Report a problem privately

Please don't open a public issue for a security problem. Instead:

1. Open this repository's **Security** tab and choose **Report a vulnerability**
   ([direct link](https://github.com/Techlm77/nowcaption-web/security/advisories/new)).
2. Say which browser and system you have, what someone could do with the problem, and the steps to show it.

Only you and the maintainer can see the report.

No GitHub account? Email [techlm77@nowcaption.co.uk](mailto:techlm77@nowcaption.co.uk) with "Security" in the subject.

## What happens next

NowCaption Web is maintained by one person. You can usually expect a first reply within a week. If the problem is confirmed,
I'll fix it on the site, keep you up to date in the report, and publish an advisory once the fix is out, with credit to
you if you'd like it.

## What counts

- The site's own code.
- What it serves with it, such as the speech engine (sherpa-onnx and ONNX Runtime, in WebAssembly).
- How it downloads, checks and keeps the speech models.

## What doesn't

- Wrong or missing words and other bugs: [open an issue](https://github.com/Techlm77/nowcaption-web/issues).
- Problems in your browser, or in the services that host the site and the models (GitHub and Hugging Face): please tell
  them.
- Anything that needs someone to control your device or browser already, such as a harmful browser extension.
- Forks, and copies on other websites.

The [desktop app](https://github.com/Techlm77/NowCaption/security) and
[NowCaption for OBS](https://github.com/Techlm77/nowcaption-obs/security) take reports in their own repositories.
