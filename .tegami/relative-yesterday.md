---
packages:
  'prosebook': patch
---

### A relative time reads one day until 42 hours

A time 38 hours back read "2 days ago", while a heading going by the calendar said "Yesterday" above it. A day now rounds up to two only from 42 hours, as other date libraries count, so it reads "yesterday". The other units round as before.
