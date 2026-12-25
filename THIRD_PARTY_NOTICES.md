# Third-party notices

Code copied into this repository from other projects. It keeps its own licence, which is not the
licence of the rest of the repository.

## React Bits

Source: <https://github.com/DavidHDev/react-bits> (components from <https://reactbits.dev>).

Files, all adapted:

- `web/src/common/ui/`: `SpecularButton.tsx`, `MaskedHeading.tsx`, `GlassSurface.tsx` and
  `toast/SwipeToast.tsx`
- `web/src/components/auth/Welcome/sub-components/effects/`: `PrismaticBurst.tsx`,
  `ElectricBorder.tsx`, `Lightning.tsx` and `SplashCursor.tsx`
- `web/src/components/auth/SignIn/sub-components/SlingButton.tsx`
- `web/src/components/chat/ChatWindow/sub-components/`: `PromptBar.tsx`, and `ThoughtLine.tsx`
  with its `thought-line.css`
- `web/src/components/audit/AuditLog/sub-components/AuditLineList.tsx`: from Line Sidebar (free,
  `LineSidebar-TS-TW`, <https://reactbits.dev/components/line-sidebar>)

Only free React Bits components are used (no paid or Pro ones), and they are credited in the
README. The Project Leader decided to keep them on 2 December 2026:
`docs/adr/0022-react-bits-licence.md`.

Use them only as part of this application. Do not sell, sublicense or redistribute them as
components, alone, in a bundle or as a port.

```text
MIT + Commons Clause License Condition v1.0

Copyright (c) 2026 David Haz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, and distribute the Software **as part of an application, website, or product**, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

## Commons Clause Restriction

You may use this Software, including for any commercial purpose, **so long as you do not sell, sublicense, or redistribute the components themselves-whether alone, in a bundle, or as a ported version.**

The same restriction covers the React Bits tools (Background Studio, Texture Lab, Shape Magic, Center Stage, Sound Lab and any tools added later) and the sounds in the sound library. **You may not sell, sublicense, or redistribute the tools or the sounds themselves, or offer the tools or a substantially similar copy of them as a hosted service-whether alone, in a bundle, or as a ported version.**

What you make with the tools is yours to use. You can use exported code, images, videos, and audio files in any personal or commercial application, website, or product, including paid ones. **You may not sell or redistribute the exports on their own, either individually or as the product itself, such as a sound, texture, background, or template pack.**

## No Warranty

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## T3 Code

Source: <https://github.com/pingdotgg/t3code> (commit `8b882372`; the files are identical at `3693a81` and `8b882372`; last changed upstream at `e94846ea`), MIT licence, unchanged below.

Files, with the changes listed:

- `web/src/components/chat/ChatWindow/markdownStreamBlocks.ts`: copied from
  `apps/web/src/components/chat/markdownStreamBlocks.ts`; `githubHeadingSlug` from
  `markdownFragments.ts` is placed in the file and the import removed.
- `web/src/app/globals.css`: the `.chat-markdown[data-streaming]` rule, from `apps/web/src/index.css`;
  here it applies to the direct children of the answer only.

They give an answer its fade-in, block by block. The choice is recorded in
`docs/adr/0031-markdown-renderer.md`.

```text
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
