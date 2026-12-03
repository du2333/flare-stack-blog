# A Moment's images and videos are one ordered list

A **Moment** first held either images or one **Video Embed**, a rule copied from Weibo that nothing technical required. The **Admin** posts game clips together with screenshots and wants to arrange them freely, so a **Moment** now holds one list of attachments in the order the Admin chose, each an image (**Media**) or a **Video Embed**: at most 50 in all, at most 9 of them videos.

- Readers see the list as one grid, in that order, and any tile opens the lightbox over the whole list, where a video plays. A video does not play inside a grid tile. A **Moment** whose only attachment is a video shows the player itself, as one whose only attachment is an image shows the image large.
- The HTTP API states the list as one field and no longer has the two it replaces (`images` and `video`). The old fields are not kept beside it: a write that sends them is refused with 400 because write inputs reject unknown fields, an agent using the Agent Skill reads the API document at the start of every task, and the version contract does not count the shape of the API as a breaking change.
- Images stay in `moment_images` and videos get a table of their own, `moment_videos`; a position is the attachment's place in the whole list, so the two tables share one sequence of positions and every write to the list rewrites both. One table for both kinds would have meant copying every image row and leaving the old table behind unused; this way nothing that reads `moment_images` (the **Media** reference rules) changes, and the previous version's code still shows a Moment's images after a rollback.
- The `video` column on `moments` is no longer read. Every write to the list still sets it to the list's first video, or null, so the previous version shows that video after a rollback. Dropping a column belongs in a major release (version contract), so the next major drops it and the code that writes it.

**Considered Options**

- Each video on a row of its own between runs of images. Simpler, since no lightbox work is needed, but an interleaved Moment becomes a tall stack and the "+N" rule of the timeline no longer has one grid to apply to.
- Keeping `images` and `video` accepted beside the new field. It would only serve scripts written against an API three weeks old, at the price of two ways to state the same thing for as long as the major lasts.
