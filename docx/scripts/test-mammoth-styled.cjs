const mammoth = require("mammoth");
const fs = require("node:fs/promises");
(async () => {
  const buf = await fs.readFile(process.argv[2]);
  const r = await mammoth.convertToMarkdown(
    { buffer: buf },
    { styleMap: ["p[style-name='Quote'] => blockquote:fresh"] },
  );
  console.log("=== output ===");
  console.log(r.value);
  console.log("=== messages ===");
  console.log(r.messages);
})();
