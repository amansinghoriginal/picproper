# Product and user experience

PicProper helps people turn photos they already have into inexpensive, print-ready U.S. passport photos. The first release focuses on paper applications. It does not capture, retouch, order prints, submit applications or guarantee acceptance.

## Five screens

| Screen | Default experience |
| --- | --- |
| Welcome | Choose Adult, Child or Baby for the batch. Select existing photos or try public samples. Keep samples separate from personal photos. |
| Photos | Skip for one photo. Allow six photos on phones and twelve on wide screens. Explain limits; never silently drop files on import or resize. Add, remove or open any photo. Change batch guidance without reimporting. |
| Align | Check both eye centers and the chin, suggested automatically in the alpha when possible. Mark the crown yourself. Correct and explicitly confirm all four points. Undo reverses one edit. Reset restores the initial marks, if any. |
| Review | Show the clean crop and a short age-specific reminder, not a score. Show problems and corrections together. Offer full-size inspection, measurements, photo tips and adjustments on demand. Use or skip the photo, then advance. |
| Save | Preview the actual 4 x 6 sheets. Offer individual 2 x 2 photos, copy counts, format options and expandable printing tips. Starting over clears the session. |

## Layout and interaction defaults

- Keep the photo prominent, with one instruction and one primary action. Use a warm white background (`#fafaf7`), dark text (`#18223c`) and blue actions (`#304fe8`). No automatic ranking or separate automation interface.
- At 760 CSS pixels or less, stack the photo above thumb-friendly controls. Use two gallery columns and reveal details on tap. On wider screens put controls beside the photo. Increase the batch limit at 920 CSS pixels. Keep the privacy shield at bottom left and the repository link at bottom right.
- Support tap-to-place, drag with a magnifier, pinch and zoom buttons. Offer pan arrows when zoomed on the photo or inspecting a crop larger than the viewport.
- **View full size** previews the 600 × 600 output pixels, not the physical print size. Keep **Back to crop** in the same place so a second tap restores the fitted view. Scrolling and panning never change the crop or invalidate approval.
- In **Adjust crop**, let people drag or pinch the fitted photo or its pale surround. Offer buttons and sliders to move, zoom or rotate the photo with live measurements. In the full-size preview, swiping only scrolls the view. Show the centerline, crown, chin, headroom and eye band during adjustment only, with a toggle. Pair green or amber with an in-range or out-of-range label. Never print overlays.
- Target [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Allow keyboard placement and nudging of every point. Provide non-drag alternatives, named controls, visible focus and spoken status changes. Aim for 44 x 44 CSS pixel touch targets. Never rely on color alone.

See [photo rules](photo-rules.md) for how warnings and overrides work.

In the [alpha editor](../README.md#try-the-alpha), try suggestions only for the open photo. No toggle or extra step. Explain what to check and prompt for the anatomical crown, never hair or headwear. Allow immediate manual input, including when inference is slow. If no suggestion is available, guide the user through all four points without speculating why. Keep every point editable. The manual build and demo start with no marks.

For Help, use the [print profile](../src/profiles/usPassportPrint.ts): `photoTips` and `reviewPrompts` by age, `photoAdvice` for shared guidance, `warningText` for corrections, and `usPassportPrint` for the sources, review date, requirements and app preferences. Describe the available alignment path, not the [drawing-only warnings](evaluation.md#final-crop-review-controls). The app checks the framing calculated from the user’s marks, coverage and opacity, not whether the points are anatomically correct, the person is alone or the photo is suitable.

## Practice without personal photos

**Try 3 samples** is only available on Welcome after startup, with no personal import in progress. It opens a labeled demo with three [local illustrations](dependencies.md#practice-portraits) for the chosen age. Keep the age fixed and the picker, add, replace and remove controls out of the demo. Use the ordinary photo session, manual placement, review, warning decisions and verified downloads. No prefilled marks, selections or simulated results. **Exit demo** and page exit cancel pending work and clear the whole session. A failed demo returns to Welcome rather than opening a partial set.
