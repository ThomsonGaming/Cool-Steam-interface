// electron-builder afterPack hook: sets the .exe icon and version info with resedit
// (pure JavaScript), so Windows builds work on Linux/macOS without Wine.
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const { productFilename } = context.packager.appInfo;
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`);
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath));
  const res = ResEdit.NtExecutableResource.from(exe);

  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'icon.ico')));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const iconId = groups.length ? groups[0].id : 1;
  const lang = groups.length ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, iconId, lang, ico.icons.map((i) => i.data));

  const info = context.packager.appInfo;
  const [maj, min, pat] = info.version.split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
  vi.setFileVersion(maj, min, pat, 0, lang);
  vi.setProductVersion(maj, min, pat, 0, lang);
  vi.setStringValues({ lang, codepage: 1200 }, {
    ProductName: info.productName,
    FileDescription: info.productName,
    CompanyName: info.companyName || 'ThomsonGaming',
    ProductVersion: info.version,
    FileVersion: info.version,
    InternalName: info.productName,
    OriginalFilename: `${productFilename}.exe`,
    LegalCopyright: `Copyright © ${new Date().getFullYear()} ThomsonGaming`,
  });
  vi.outputToResourceEntries(res.entries);

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log(`  • set icon and version info  file=${path.basename(exePath)}`);
};
