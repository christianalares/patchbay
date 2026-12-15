The Geist variable font (Latin subset) comes from [Fontsource](https://fontsource.org/fonts/geist) under the [SIL Open Font License](Geist-LICENSE). The Slack and agent marks in this directory come from [SVGL](https://svgl.app/) under its [MIT license](LICENSE). The landing page also uses the existing site provider and client marks. Trademarks belong to their owners.

The receiver images are 1561 and 800 pixel wide AVIF encodings of the studio prototype's patchbay-connected.jpg. The leads and faceplate artwork use that original coordinate system.

The [share video](../../../../public/patchbay.mp4) is a five-second render of the three Patchbay strokes in brushed metal. The [JPEG](../../../../public/patchbay.jpg) and [touch icon](../../../../public/apple-touch-icon.png) use its opening frame. Keep the 1200 × 630 poster and video in sync with the metadata in [home.tsx](../home.tsx). If the video path changes, update the [byte-range handler](../../../share-video.server.ts) as well.

The [SVGL catalog](https://api.svgl.app/) supplies the original assets. The files in `agents/` use the dark variants for Codex, Cursor and GitHub Copilot. The other four are Claude Code, Gemini, Raycast and Visual Studio Code. They are served locally.

Gmail, Railway and Vercel use the marks from the dashboard’s provider assets. The two monochrome marks use the same warm white as GitHub on the console.
