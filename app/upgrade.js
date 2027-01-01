'use strict';
// Start this generation in its own DB. Versions 0.2 and 0.3 can otherwise
// silently lose new workspace data if an old build is run after an upgrade.
const { DatabaseSync } = require('node:sqlite');
const { join } = require('node:path');
const { existsSync, linkSync, unlinkSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
function workspaceFile(dir) {
  const current = join(dir, 'workspace.sqlite'),
    legacy = join(dir, 'businesses.sqlite');
  if (existsSync(current) || !existsSync(legacy)) return current;
  const temp = join(dir, 'copy-' + randomUUID() + '.sqlite');
  const db = new DatabaseSync(legacy, { readOnly: true });
  try {
    db.prepare('SELECT id,name,payload,rev FROM books LIMIT 1').get();
    db.prepare('VACUUM INTO ?').run(temp);
    // Exclusive link prevents two launches from replacing an existing copy.
    linkSync(temp, current);
  } finally {
    db.close();
    if (existsSync(temp)) unlinkSync(temp);
  }
  return current;
}
module.exports = { workspaceFile };
