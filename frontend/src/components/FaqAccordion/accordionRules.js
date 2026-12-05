/*
  FAQ accordion rules, kept apart from the component so they can be tested on their own.
  One question is open at a time (or none): the state is the id of the open question, or null.
*/

/* Choosing the open question closes it; choosing any other one opens it (which closes the last one). */
export function toggleOpen(openId, id) {
  return openId === id ? null : id;
}

/*
  Arrow-key movement between question buttons: the index to focus next, or -1 when the key (or the
  current index) is not one this handles. Down and Up wrap around; Home and End jump to the ends.
*/
export function focusTarget(key, index, count) {
  if (count < 1 || index < 0 || index >= count) return -1;
  if (key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return -1;
}
