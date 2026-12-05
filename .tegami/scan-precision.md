---
packages:
  'prosebook': patch
---

### `scan` is more precise about calls, logs, test folders and dates

A call counts by its root only one level down, so `toast.classList.replace(…)` is no toast. `window.alert`, `window.confirm` and `Alert.alert` count. Logs (`log`, `logger`, `console`, `Sentry`) are passed by unless `scan.skipCalls` says otherwise. `__tests__`, `__mocks__`, `mocks`, `testing` and `fixtures` folders, `*-test.*` files, tools' configs and `eslint-rules` aren't read. `toDateString()` and `toTimeString()` are formatting in code, and `Math.round(n)` before a unit is named as the value, found once.
