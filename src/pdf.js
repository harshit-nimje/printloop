// How many pages a PDF holds, counted without turning the file into a string: ~0.65 ms per MB, which is
// what makes it safe inside a Worker's CPU budget. The worker and the To-Do automations share it, so the
// price of an automation's post is counted the same way as a normal one.
//
// limit: a page object the file no longer uses (an incremental update, an editor's leftover) still counts,
// so this can read a little high. It never reads low, and the count only ever wins when it is above the app's.
export const pdfPages = b => {
  let c = 0;
  for (let i = b.indexOf(80); i > 0 && i < b.length - 5; i = b.indexOf(80, i + 1)) { // 80 = "P"
    if (b[i + 1] !== 97 || b[i + 2] !== 103 || b[i + 3] !== 101 || b[i - 1] !== 47) continue; // "/Page"
    // skip the gap, then reject a word: "/Pages", or the words "/Page to add a page" in a text stream
    let k = i + 4; while (b[k] === 32 || b[k] === 10 || b[k] === 13) k++;
    if (b[k] >= 65 && b[k] <= 122) continue;
    let j = i - 2; while (b[j] === 32 || b[j] === 10 || b[j] === 13) j--;
    if (b[j] === 101 && b[j - 1] === 112 && b[j - 2] === 121 && b[j - 3] === 84 && b[j - 4] === 47) c++;
  }
  return c;
};

// The page count the server vouches for, or null when the poster's number has to stand (the job is then marked
// unverified). One rule for a post, an edit and a To-Do automation.
// shortcut: only PDFs up to 8 MB are counted (the free plan has 10 ms CPU), and pages inside compressed object
// streams aren't seen. Upgrade: count in the app and sign it.
export const countPages = (buf, type) => buf && type === "application/pdf" && buf.byteLength <= 8 << 20 ? pdfPages(new Uint8Array(buf)) || null : null;   // 0 = none seen, not "no pages"
