# Highwater Too

Write screenplays and manuscripts in VS Code, in the `.highland` files of Highland 2. Highwater Too opens and saves `.highland` files safely, so Highland 2 still opens them afterwards. It gives them a page that looks and works like Highland's, prints PDFs laid out as Highland lays them out, and keeps a history of every save.

<!-- Same image as the repo README's hero shot. -->
![A screenplay in the Highwater Editor](https://raw.githubusercontent.com/eugenefischer/highwater-too/main/docs/images/hero.png)

**Contents:** [Getting started](#getting-started) · [The Highwater Editor](#the-highwater-editor) · [The sidebar](#the-sidebar) · [Print and export](#print-and-export) · [Plain files](#plain-fountain-md-and-txt-files) · [Writing history](#writing-history) · [Shortcuts](#keyboard-shortcuts) · [Settings](#settings) · [Known limitations](#known-limitations)

## Getting started

**Requirements:** VS Code 1.100 or later. The writing history needs git. On a Mac, if you don't have git yet, run `xcode-select --install` in Terminal.

- **Open a document.** Open a `.highland` file from the Explorer, or run **Highwater Too: Open Document…**. It opens in the Highwater Editor. Saving writes your text back into the file and keeps everything else in it: settings, Bin, Scratchpad and images. The first time you save a file in each session, a backup of the original is made first.
- **Start a new one.** **New Document…** makes a blank screenplay or manuscript, either as a `.highland` file or as a plain `.fountain` or `.md` file.
- **If another app changes the file.** If Highland 2 (or anything else) changes the file while it's open here, and you haven't edited it, it reloads. If you have edited it, you're asked, as Highland asks:
  - **Save Anyway** keeps your version.
  - **Revert** keeps the other app's version.
  - **Save As…** puts your version in a new file.
  - **Compare** shows the two side by side.

  Whichever version loses is kept in the writing history, or in the backups if the history is off.

## The Highwater Editor

<!-- Screenshot: the top bar and a page of dialogue, showing wrapped dialogue lines indented. -->
![Dialogue in the Highwater Editor](https://raw.githubusercontent.com/eugenefischer/highwater-too/main/docs/images/editor.png)

Your script appears in a page-width column of Courier Prime, as in Highland 2. Every line of a speech is indented, including lines that wrap. Bold, italics, notes and omitted text are styled where they are.

- **Top bar:**
  - Switches between your text and the printed pages (⌘E).
  - Opens the template window, which shows each template with a page of your text in it, plus its options, such as fonts.
  - Has a theme menu (the dotted circle at the top right), as in Highland 2: its eleven colour themes and your own, each shown with its colours. ↑ and ↓ try each one on the page and, if you like, the whole window; Enter keeps it and Escape puts back the one you had.
  - **Manage Themes…** at the foot of that menu makes your own themes from Highland's ten theme colours, imports a theme from a link made by Highland's theme builder, and copies a theme's link to share. It also has **Show dark PDF pages with dark themes**.
- **Counts:** characters, words and the exact page count, at the foot of the text.
- **Writing keys:** Highland's (see [Shortcuts](#keyboard-shortcuts)).
- **Completion:** in a screenplay, start a line in capitals and the characters who already speak are offered, most frequent first. You're also offered scene-heading prefixes and transitions, the script's locations after `INT.` or `EXT.`, and times of day after ` - `.
- **Markers:** ⌃M inserts one. ⌃⌥M jumps to the next.
- **Right-click menu:** right-click a word to select it, as on a Mac, then choose **Look Up** (the Dictionary app), **Search with Google**, **Cut to Bin** or **Copy to Bin**, **Format** (bold, italic, underline), **Transformations** (upper or lower case) or **Speech**, beside Cut, Copy and Paste. (macOS's own menu items, such as Services and Writing Tools, aren't available in VS Code.)
- **Check Spelling While Typing** (the editor's ⋯ menu; **Stop Checking Spelling** turns it off): American English, off by default. Misspelled words get red dots underneath. Right-click for suggestions, **Ignore** or **Learn Spelling**. ⌘; goes to the next misspelling.
- **Paragraph numbers, Go to Paragraph, Show Invisibles and Show Page Breaks:** as in Highland. The editor's ⋯ menu offers Show or Hide for each, whichever applies. Show Page Breaks marks where each printed page starts with a short line and the page number in the right margin; it catches up a second after you stop typing.
- **Typewriter Scrolling** (**Enable Typewriter Scrolling** in the editor's ⋯ menu): the line you're typing stays one line below the middle of the editor, for every document. Typing, Return and deleting bring it back there; clicking, the arrow keys and scrolling don't.
- **Text size:** ⌘+ and ⌘− change it. ⌥⌘0 resets it.

VS Code opens .fountain files and .highland files in the Highwater Editor (and .md files, once you choose Highwater Too for them). A result from VS Code's Search across files opens its document at the top, not at the result: VS Code doesn't pass the line to a custom editor. Use ⌘F in the document to find it; the Find box shows how many matches there are. To see a document as plain text, for other extensions or multiple cursors, use VS Code's **Reopen Editor With… → Text Editor**. It is a plain view: it keeps the highlighting and the outline, and you can edit there, but Highwater's writing keys, completion, Bin commands and the rest work only in the Highwater Editor.

## The sidebar

<!-- Screenshot: the sidebar's tab row with the Bin open, a few cards visible. -->
![The Bin in the sidebar](https://raw.githubusercontent.com/eugenefischer/highwater-too/main/docs/images/sidebar.png)

The sidebar on the left of the page (⌘0 shows or hides it) has Highland's panels plus two new ones.

- **Navigator** (⌘1): scenes, sections, synopses, notes, images, links and markers, with the one you're in highlighted. Click to jump there. Type in the filter box to find an item. The eye button chooses which kinds are listed. Drag a scene, section or heading to move its text, with everything under it.
- **Bin** (⌘2): text you've set aside. Drag text in to cut it there, or use ⌥⌘X (cut) or ⌥⌘C (copy). Drag a card back into the text to use it. Click a card to read or edit it.
- **Assets** (⌘4): the document's images. Drag one into the text to insert it.
- **Scratchpad** (⌘5): notes, saved as you type.
- **Writing History:** this document's saves (see [Writing history](#writing-history)).
- **Works:** everything in your writing history. With no Highwater Editor in front, the Works panel is also in VS Code's own sidebar (the Highwater Too icon in the Activity Bar), under **Open Document…** and **New Document…**, so you can open a work, or restore one from the mirror, with no document open.

## Print and export

<!-- Screenshot: the pages view with the print options at the foot. -->
![The printed pages](https://raw.githubusercontent.com/eugenefischer/highwater-too/main/docs/images/pages.png)

- **Pages** (⌘E): the PDF exactly as it will export, in place of the text, keeping your place. Clicking in the Navigator moves around the pages too. The print options are at the foot: revision colours and stars, paragraph numbers, synopses, notes and the title page. **Save As PDF** is beside them.
- **Export Word Document** (manuscripts only): a `.docx` built from ordinary Word styles, with a real header, page numbers, lists and tables, so it can be edited and sent out. Word works out its own page breaks, so the page count can differ a little from the PDF. The `highwater.docxFont` setting chooses between Courier New and Courier Prime (embedded in the file).
- **Export Text:** the text as `.fountain`, `.md` or `.txt`, or as a `.textbundle` (the text with its images, for apps that read TextBundles), without revision marks. A screenplay can also go out as a Final Draft `.fdx` file, which keeps revisions (a revision set for each colour) and notes; sections are left out. A screenplay or manuscript can also go out as Rich Text (`.rtf`), laid out like its PDF (title page, header and footer included) and following the print options for notes, synopses and revision colours. Exports are always new files, separate from the writing history.

**Markdown files from other apps.** A `.md` manuscript can start with YAML front matter (the `---` … `---` block Typora and Obsidian use) and contain HTML comments (`<!-- … -->`). Both are dimmed in the editor, left out of the word count and the Navigator, and never printed as text, as those apps leave them out too.

**A manuscript's title page in YAML.** A manuscript's title page can be Highland 2's `Title:` … lines, or YAML front matter with the same fields in lower case: `title`, `credit`, `author`, `source`, `contact`, `notes`, `copyright`, `draft_date`, `date`, `revision`, and `tl`, `tr`, `cc`, `bl`, `br` for the corners. A field of several lines is a `|` block:

```yaml
---
title: The Story
author: A. Writer
contact: |
  A. Writer
  writer@example.com
tr: About 5,000 words
---
```

It prints exactly as the same fields in Highland's form. Other keys (tags, lang…) stay out of the title page. With a YAML title page, `Title:` lines after it are ordinary text. **Convert Title Page to YAML Front Matter** and **Convert Title Page to Highland Style** (Command Palette) convert one form to the other, field for field, as one ⌘Z step. The Title Page Builder keeps whichever form a manuscript has, and gives a plain `.md` manuscript without a title page YAML; a `.highland` manuscript gets Highland's form, which Highland 2 can read (it shows YAML front matter as text).

**Templates.** These six print line for line with Highland 2's own PDFs: Screenplay, Multi-Cam, Stage Play, Graphic Novel, Manuscript and Plain Text. The eight prose templates (Novel, Treatment, Modern Standard, Article, Bulletin, Speech, MLA Report, Wiki) also match line for line when Highland's fonts are available, and closely otherwise (see [Known limitations](#known-limitations)). The chosen template is saved in the document, as Highland saves it.

Highland's directives work: `{{HEADER}}`, `{{FOOTER}}`, `{{PAGENUMBER}}`, `{{SERIES}}`, `{{TIMESTAMP}}`, `{{TOC}}` and `{{INCLUDE}}`. A few of Highland 2's layout bugs are fixed rather than copied: footers are centred, text never runs over the footer, block quotes wrap at the margin, and there is no blank last page.

## Plain .fountain, .md and .txt files

`.fountain` files open with Highwater Too. For a `.md` or `.txt` file, click the language name in the status bar and choose **Highwater Markdown** or **Highwater Plain Text**. To open every `.md` file that way, run **Open .md Files with Highwater Too…**. Note that Highland's Markdown differs from standard Markdown in places. For example, every line is a paragraph, and `===` is a page break.

Plain files get everything, including the Bin, Scratchpad and Assets. A plain file can't hold a Bin or Scratchpad, though, so those are kept in the writing history instead, and only Highwater Too shows them. Images go in a `<name> assets` folder beside the file.

- **Convert to .highland File…** gathers a plain file and its extras into one `.highland` file.
- **Convert to .fountain / .md / .txt File…** goes the other way.

The writing history, Bin, Scratchpad and images move with the work either way.

Opening a Final Draft (`.fdx`) file converts it, as Highland 2 does: a new `.highland` screenplay is made beside it and opens. The `.fdx` file is left as it was.

## Writing history

<!-- Screenshot: the Writing History panel with a save selected, showing its Compare and Revert buttons. -->
![The Writing History panel](https://raw.githubusercontent.com/eugenefischer/highwater-too/main/docs/images/history.png)

Every save is recorded in a git repository on your computer, as a record of how each work was written. It's on from the first save and needs nothing set up beyond git.

- **What's recorded:** everything in the document at each save: text, Bin, Scratchpad, settings and images. Each save notes how many words it added or removed.
- **When:** every save, whether ⌘S or an autosave. Documents save themselves every 10 minutes while they have unsaved changes; **Settings… → Backup** changes that (only ⌘S, when you stop typing for a number of seconds you choose, or every 3 to 60 minutes).
- **Where:** one repository for all your writing, in your system's application-data folder, with one branch per work. **Settings… → Backup** moves it (History Folder → Set…). Avoid folders synced by Dropbox, iCloud and the like, which can damage git repositories.

**In the Writing History panel**, the latest saves are listed first; scroll to the end and older ones load, as far back as the history goes. Select a save to see three buttons:

- **Label** names the save ("Sent to agent", "Draft 2"). Type the label and press Enter; Escape leaves it as it was, and an empty label removes it. The label shows under the save, in the Works panel too, and in the Compare bar. **Label Current Version…** (in the More menu and the Command Palette) saves any changes and labels that save. **Show Only Labelled Saves** in the More menu lists just those. Labels sync with the mirror (a label changed on two computers keeps the later one), and the history's README lists them.
- **Compare** marks what has changed since the save in your text: added text in green, removed text in red and struck through. ‹ and › at the top move between changes. The text can’t be changed while comparing: double-click a spot to stop and edit there, or press **Done** or Escape. **Revert** in the bar goes back to the save and stops comparing.
- **Revert** puts that save's text, Bin and Scratchpad back and saves the document. The revert is recorded as a save, so nothing is removed from the history.

The panel's foot shows when the document was last saved and when the mirror last synced, beside Export and the More (⋯) menu with the rest: syncing, connecting to another work, revealing the history folder, labelling the current version, showing only labelled saves, turning the history off or on for this document, and **Manage Writing History…**, which opens Settings → Backup. **Export Writing History…** writes one work's history as a file anyone can open with `git clone`.

**In the Works panel**, every work is listed by where it is: on this computer, in the history only, or on the mirror only. Select a work to open or restore it and see its saves. Each work has a title, taken at its first save from its title page, its first heading (manuscripts) or its file name, as chosen in **Settings… → Backup**. Its **More** menu has these options:

- **Rename…** gives the work a new title and, if you tick **Also change file name?**, its file a new name (the two can differ). The rename is recorded in its history, and your other computers offer to rename their copy of the file. Only works whose history is on this computer can be renamed.
- **Remove from This Computer…** takes its history off this computer and leaves it on the mirror.
- **Delete Writing History…** deletes it for good, everywhere or only here.

Neither touches the file itself.

**On more than one computer.** A history mirror, set up in **Settings… → Backup**, keeps the history in step with any git server: GitHub, GitLab, Gitea or Forgejo, an SSH server, or another disk. It can create the repository for you. **Sync with Mirror** chooses when: after every save, every 5 to 60 minutes, or only when you click Sync.

- **What's shared:** each computer keeps only the works used on it. A work saved elsewhere comes over when you restore it, from the Works panel or with **Open Work from History…**.
- **Saves on two computers:** they are joined; neither is overwritten.
- **An older save:** if a file you open is an older save than the mirror's latest, you're asked whether to update it or carry on from this version.
- **Signing in:** github.com uses VS Code's GitHub sign-in. Other HTTPS servers ask once for a username and access token, kept in VS Code's secure storage. SSH uses your SSH key.

**Finding a document's history.** A `.highland` file carries an ID that links it to its history. A plain file is found by its path, or anywhere once it's linked: turn on **Link .fountain and .md files to their history** in **Settings… → Backup** (or run **Link Writing History to This File** for one file). A linked file ends with a line naming its history, `[[highwater: …]]` in a `.fountain` file or `<!-- highwater: …-->` in a `.md` file, which other Fountain and Markdown apps don't show either. The Highwater Editor hides it and keeps it safe from edits, and it never prints.

- **A file the history doesn't know:** it's looked up by ID, exact text or file name, and you're always asked before it's connected.
- **A copy of a work's file:** you're asked whether it's a separate work or the work's file now.
- **A moved file:** it's followed without asking.

If Highland 2 saved a file and it was then renamed, it may lose its link. **Connect to a Work's History…** joins it back.

## Keyboard shortcuts

Highland 2's shortcuts are on by default (`highwater.highlandShortcuts`). On Windows and Linux, ⌘ is Ctrl.

| Keys | Action |
|---|---|
| ⌘B, ⌘I, ⌘U | Bold, italic, underline |
| ⌃⇧= | Highlight |
| ⌘/ | Note |
| ⌘Y | Omit (boneyard) |
| ⌘⇧. | Centre |
| ⌃U, ⌃⇧U | Upper case, lower case |
| ⌃M, ⌃⌥M | Insert marker, go to next marker |
| ⌃G | Go to paragraph |
| ⌥⌘X, ⌥⌘C | Cut to Bin, copy to Bin |
| ⌘E | Text or pages |
| ⌘0 | Show or hide the sidebar |
| ⌘1, ⌘2, ⌘4, ⌘5 | Navigator, Bin, Assets, Scratchpad |
| ⇧⌘I | Show Invisibles |
| ⌘+, ⌘−, ⌥⌘0 | Larger, smaller, reset text size |

## Settings

**Settings…** (in the Highwater Editor's ⋯ menu, or the Command Palette) opens the Settings window, laid out as Highland 2's: General, Document, International, Themes and Backup tabs. Backup is Highland's Backup redone for the writing history: **Save Automatically** (every 10 minutes unless you choose only ⌘S, when you stop typing, or another interval; every save is recorded), **Record writing history**, **Also record a save when exporting a PDF or Word file**, the history folder, and the history mirror. Each setting there is also a VS Code setting, listed below.

| Setting | Default | What it does |
|---|---|---|
| `highwater.editorFont` | Courier Prime | The editor's font: Courier Prime or Highland Sans (the same width, so lines still break where they print). |
| `highwater.columnWidth` | Narrow | The text column: Narrow is the printed page's width; Medium and Wide are wider, and their lines no longer break where they print. |
| `highwater.lineSpacing` | Normal | Tight, Normal or Loose. |
| `highwater.invisiblesBrightness` | 100 | How bright Show Invisibles' marks are (0 to 100). |
| `highwater.saveCursorPosition` | off | Reopening a document puts the cursor back where it was. |
| `highwater.sidebarText` | Normal | The sidebar's text size: Normal, Large or Largest. |
| `highwater.navigatorMarkup` | off | The Navigator shows sections, synopses and notes with their markup (`#`, `=`, `[[ ]]`). |
| `highwater.excludeNotesFromWordCount` | off | Leave the words in notes out of the word count. |
| `highwater.sceneHeadingBold` | on | Scene headings in bold, in the editor and the printed pages. |
| `highwater.sceneHeadingUnderline` | off | Scene headings underlined, in the editor and the printed pages. |
| `highwater.sceneHeadingDoubleSpaced` | on | Two blank lines before each scene heading on the printed pages (off: one). |
| `highwater.autoUppercaseSceneHeadings` | on | Typing a scene heading (INT., EXT., EST. or I/E) puts the whole heading in capitals. |
| `highwater.autoCompleteLocations` | on | Suggest the script's locations after INT. or EXT. |
| `highwater.autoCompleteCharacterNames` | on | Suggest the script's character names when you start a cue. |
| `highwater.moreContd` | on | Print (MORE) and (CONT'D) where a speech breaks across pages; off, the speech still breaks in the same place. |
| `highwater.synopsesItalic` | off | Synopses in italics, in the editor and when synopses are printed. |
| `highwater.useCustomTerms` | off | Use your own scene-heading prefixes, times of day, transitions and (MORE)/(CONT'D) words, below. They decide what counts as a scene heading or transition, what completion offers, and what prints where a speech breaks across pages. |
| `highwater.customLocations` | INT., EXT., EST., I./E., E./I. | A line starting with one of these is a scene heading. |
| `highwater.customTimes` | DAY, NIGHT, … | Times of day completion offers after a heading's ` - `. |
| `highwater.customTransitions` | TO:, FADE OUT. | A line in capitals ending with one of these is a transition. |
| `highwater.customMore`, `highwater.customContd` | (MORE), (CONT'D) | Printed where a speech breaks across pages. |
| `highwater.theme` | Match VS Code | The colour theme for the Highwater Editor: VS Code's colours, one of Highland 2's, or one of your own. |
| `highwater.customThemes` | none | Your own themes (easiest to change with Manage Themes…). |
| `highwater.themeWindow` | on | Choosing a theme also colours the rest of VS Code to match. |
| `highwater.darkPages` | off | With a dark theme, show the printed pages dark too. Saved PDFs are unchanged. |
| `highwater.fontSize` | 0 | Text size in the Highwater Editor, in pixels. 0 follows VS Code's font size, scaled to about Highland's. |
| `highwater.paragraphNumbers` | off | Paragraph numbers in the margin. |
| `highwater.typewriterScrolling` | off | The line being typed stays one line below the middle of the editor. |
| `highwater.pageBreaks` | off | Show Page Breaks: where each printed page starts, in the right margin. |
| `highwater.spellCheck` | off | Check spelling while typing (American English). |
| `highwater.spellingWords` | none | Words added with Learn Spelling. |
| `highwater.highlandShortcuts` | on | Highland 2's shortcuts instead of VS Code's. Off: Preview is ⌃⌥P. |
| `highwater.docxFont` | Courier New | Font for Export Word Document: Courier New, or Courier Prime embedded. |
| `highwater.templates.*` | Highland's | Each template's options, such as fonts. Easiest to change in the template window. |
| `highwater.autoSave` | every 10 minutes | How often screenplays and manuscripts save themselves: only ⌘S, when you stop typing, or every 3–60 minutes. |
| `highwater.autoSavePause` | 1 | With “when you stop typing”: the seconds without a change before saving. |
| `highwater.writingHistory` | on | Record saves in the writing history. |
| `highwater.saveOnExport` | on | Save a document with unsaved changes before exporting a PDF or Word file. |
| `highwater.titleFromTitlePage` | on | A new work's title is its title page's Title (a manuscript's `CC` line without one). |
| `highwater.titleFromHeading` | on | Else, for a manuscript, its first top-level heading; otherwise the file name. |
| `highwater.mirrorSync` | after every save | When the writing history syncs with its mirror: after every save, every 5–60 minutes, or only on Sync. |
| `highwater.historyFolder` | system default | Where the writing history and backups are kept. |
| `highwater.historyRemote` | none | The git remote that mirrors the writing history. |
| `highwater.historyMatchMinWords` | 50 | The fewest words a file needs to be recognised by its text, so empty files and templates never match. |

## Known limitations

- **Not built yet:** statistics, goals and sprints (the sidebar's Statistics panel is a placeholder), Revision Mode, Gender Analysis, opening `.textbundle` files.
- **Prose template fonts:** the prose templates use Highland 2's fonts. Highland Sans, Amiri, Lato and Merriweather come with Highwater Too. Georgia, Times New Roman and Avenir Next are used when they're installed, and SF Pro Display and New York when Highland 2 is. Otherwise a stand-in prints (you're told when you export), and lines and pages can fall differently. Nested list items are indented, where Highland prints them flat.
- **Windows:** not tested yet.

## Licence

MIT. Fonts are under their own open licences (SIL Open Font License and others), each included. The spelling dictionary is Hunspell's en_US from SCOWL (MIT and BSD). Highwater Too is not affiliated with Quote-Unquote Apps or Highland 2.
