# Classifying tasks: examples and hard calls

Use this when the rubric in `SKILL.md` leaves you unsure. The examples show the level a task lands on with the default rules. Project hints take priority over everything here.

## Contents

- Examples by task type
- Calls that are easy to get wrong
- Stakes and checkability

## Examples by task type

### coding

- **low**: rename a symbol across files; fix a typo, or an off-by-one that a failing test points at; add a field to a data class and its serializer; write a unit test for one pure function; bump a dependency with no API change; add a log line.
- **medium**: implement a feature inside one module from a clear spec; fix a bug with a known reproduction; refactor a few files that existing tests cover; write the test suite for a module; add an API endpoint that follows the existing pattern; review an ordinary pull request.
- **high**: design and build a feature that crosses services or layers; find the cause of an intermittent or unreproduced failure; concurrency, caching or performance work with no known cause; a schema or data migration; security-sensitive code (authentication, cryptography, input handling at a trust boundary); a refactor with weak test coverage; a review of any of these.

### analysis

- **low**: compare two options on stated criteria; do a short calculation; explain what a stack trace says.
- **medium**: plan a small project; turn a handful of sources into a recommendation; estimate the effort of a well-understood change.
- **high**: an architecture decision with long-term cost; root-cause analysis across systems; research synthesis with conflicting sources; anything with real math or proofs.

### summarization

- **low**: summarize one document, thread or meeting.
- **medium**: summarize several related documents, or one long one for a specific audience.
- **high**: turn many documents into themes, or summarize where an omission carries risk (legal, medical, incident reports).

### extraction

- **low**: pull named fields from documents with a regular layout.
- **medium**: fields that need light interpretation, or inputs with varied layouts.
- **high**: extraction where a wrong value is costly (contracts, financial statements), or where the schema is large and conditional.

### classification

- **low**: sort items into a few clear labels.
- **medium**: many labels, or labels that need some judgment.
- **high**: policy-heavy decisions (moderation, compliance), or labels whose errors are costly.

### chat

- **low**: a factual question, or how a command works. Often trivial enough to skip routing altogether.
- **medium**: explaining a concept in depth; talking through a design.
- **high**: a sensitive or high-stakes conversation where nuance matters.

### creative

- **low**: a short product blurb; variations of a headline.
- **medium**: a blog post or an email sequence in a given voice.
- **high**: long-form writing with a distinctive voice; a brand narrative; a rewrite for a demanding audience.

### translation

- **low**: plain text between major languages.
- **medium**: interface strings with placeholders; text with domain terms.
- **high**: legal, medical or marketing text, where tone and precision both matter.

### agentic

- **low and medium**: a multi-step run across a few tools with a clear goal, such as gathering data from several systems into a report.
- **high**: a long unattended run with branching decisions, or one that changes real systems.

### vision

- **low**: read text or a number off a screenshot.
- **medium**: describe an interface or a chart; compare a screenshot with a design.
- **high**: interpret dense diagrams or scans where details matter; review a complex layout visually.

## Calls that are easy to get wrong

- **Small diff, hard problem.** A one-line fix for a race condition is high. The work is in the diagnosis, not the typing.
- **Big diff, easy problem.** Renaming a symbol in two hundred files is low. Size alone does not raise complexity when the change is mechanical and a compiler or test run confirms it.
- **"Quick" in the request.** How the person phrases it does not change the task. "Quickly fix the flaky test" may still be high.
- **Tools do not make a task agentic.** Editing code with a dozen tool calls is coding. Agentic is for runs where sequencing tools and recovering from surprises is the hard part.
- **Reading before writing.** "Understand this codebase and propose a design" is analysis at the level of the design, not summarization.
- **Review.** Reviewing work is at least as hard as doing it. Classify a review at the level of the change under review.
- **Unknown scope.** If you cannot tell how far a change reaches, treat scope as high until a quick look says otherwise. A search by a haiku subagent is a cheap way to find out.
- **Follow-ups.** A follow-up that changes the kind or size of the work gets a fresh classification. "Now do the same for the other three services" is a new and larger task.

## Stakes and checkability

Two questions settle most borderline cases.

1. **What does a subtle mistake cost?** If it would lose data, leak something, charge someone wrongly or break production, go up one level. A stronger model is cheap next to the cleanup.
2. **Will anything catch a wrong answer?** If a test suite, a compiler or a schema check will, a smaller model is safe: its mistakes surface at once and a retry is cheap. If only careful reading would catch it (a security review, an architecture recommendation, a legal summary), go up.
