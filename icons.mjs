import fs from 'node:fs';
const used =
  'layout-dashboard arrow-left-right file-text receipt-text chart-no-axes-column book-open settings chevrons-up-down plus circle-help arrow-up-right arrow-down-left arrow-right arrow-left chevron-right chevron-left check check-check circle-check x ellipsis download upload landmark wallet trending-up trending-down circle-dollar-sign wallet-cards file-down file-up list-filter trash-2 triangle-alert calendar-days info search building-2 shield-check hard-drive hard-drive-download database-backup folder-open printer clipboard-list badge-check rotate-ccw files pencil mail panels-top-left book-open-text circle-play ungroup circle-plus circle-minus calendar-check-2 library-big mouse-pointer-click sparkle sparkle-dashed banknote calendar clock clock-3 scale graduation-cap laptop cloud-off file-spreadsheet circle-alert history badges file-check-2 contact-round circle-dot book-marked users chart-column panel-left menu minus copy arrow-up arrow-down badge-dollar-sign hand-coins coins icons file-plus-2 circle-arrow-right lock-keyhole file-clock store package open-in-new-window archive-restore lock-keyhole-open undo-2 receipt notebook-tabs wrench arrow-right-left file-box table-2 vault chevron-down circle-dashed dot play book-check badge-info party-popper list-checks external-link rows-3 zoom-in banknote-arrow-down banknote-arrow-up notebook-pen truck shopping-cart sparkles message-circle-question send unplug log-out house package-check boxes shield ellipsis calendar-x calendar-range clipboard-check box sun moon monitor archive tag tags calendar-plus file-pen-line calendar-clock calculator list-todo user-round plus-circle folder-kanban circle-percent factory scale inbox paperclip repeat-2 circle-arrow-down file-plus file-minus arrow-down-up chart-pie badge-percent book-dashed warehouse chart-line chart-bar menu square-arrow-out-up-right arrow-down-to-line'.split(
    ' ',
  );
const icons = {};
for (const key of used) {
  const path = 'node_modules/lucide-static/icons/' + key + '.svg';
  if (!fs.existsSync(path)) {
    console.warn('skipped', key);
    continue;
  }
  icons[key] = fs
    .readFileSync(path, 'utf8')
    .split(/<svg[^>]*>/)[1]
    .split('</svg>')[0]
    .trim();
}
fs.writeFileSync(
  'app/assets/icons.js',
  '// Lucide, see Lucide-LICENSE.txt\nconst icons = ' + JSON.stringify(icons) + ';',
);
