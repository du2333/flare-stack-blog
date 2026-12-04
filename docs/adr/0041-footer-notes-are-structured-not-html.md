# Footer Notes are structured, not HTML

The **Admin** can add a few **Footer Notes** to **Site Config**: each is a line of text with an optional link and an optional small icon, and the footer of every public page shows them whatever the **Theme** ([#342](https://github.com/du2333/flare-stack-blog/issues/342)). They cover what forks actually asked for or commonly show: an ICP filing number linking to beian.miit.gov.cn, a public-security filing number with its emblem, a 萌备 number, a licence statement such as CC BY-NC-SA. The text may name the current year and the author with `{year}` and `{author}`; there is no other templating.

The copyright line is no longer built in. It is the **Footer Note** that Site Config starts with, `© {year} {author}`, which the Admin may change or remove like any other; a Site Config saved before Footer Notes existed shows it, and an empty list shows none. "All Rights Reserved" is dropped from it: it has had no legal effect since the Buenos Aires Convention lost its last member outside Berne, and it contradicts a licence note beside it.

Each footer form of the **Theme Recipe** places the notes where it placed the copyright, in its own alignment and small type. A Theme cannot leave them out, because a filing number that disappears with a change of Theme puts the site out of compliance.

## Considered Options

- **Free HTML or Markdown.** Rejected: content outside the Theme's styles cannot look right in four footer forms, and a field that takes markup becomes the place for analytics scripts and `<style>` overrides, which the project does not offer.
- **One plain-text field.** Rejected: a filing number has to link to the registry, and several notes need to wrap as separate items.
- **A field for the filing number.** Rejected: it fits mainland-hosted sites only, and the same shape serves every other note.
- **Keeping the copyright line built in and adding notes beside it.** Rejected: it cannot be changed, so a licence note would sit beside "All Rights Reserved".
