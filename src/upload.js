const multer = require('multer');
const { HttpError } = require('./http');

// Pictures are read into memory and then saved in the database (see db.saveFile), not on disk,
// because the host's disk is wiped on every restart.
function makeUploader() {
  const fileFilter = (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new HttpError(400, 'Only image files are allowed'));
    }
    cb(null, true);
  };
  return multer({ storage: multer.memoryStorage(), fileFilter, limits: { fileSize: 8 * 1024 * 1024 } });
}

// Student 3D models (.stl). Kept in memory, then saved in the database like the pictures,
// but never served from the public /uploads address (only the admin can download them).
const STL_MAX_MB = 25;
function makeStlUploader(field) {
  const fileFilter = (req, file, cb) => {
    if (!/\.stl$/i.test(file.originalname || '')) return cb(new HttpError(400, 'Only .stl files are allowed'));
    cb(null, true);
  };
  const upload = multer({ storage: multer.memoryStorage(), fileFilter, limits: { fileSize: STL_MAX_MB * 1024 * 1024, files: 1 } })
    .single(field);
  return (req, res, next) => upload(req, res, err => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(400, `The STL file is too large (${STL_MAX_MB} MB maximum)`));
    if (err.code && String(err.code).startsWith('LIMIT_')) return next(new HttpError(400, 'Invalid upload'));
    next(err);
  });
}

// Basic sanity check so a renamed random file is not stored as an STL.
// ASCII STL starts with "solid"; binary STL is an 80-byte header, a triangle count, then 50 bytes per triangle.
function looksLikeStl(buf) {
  if (!buf || buf.length < 15) return false;
  if (buf.slice(0, 5).toString('latin1').toLowerCase() === 'solid') return true;
  if (buf.length < 84) return false;
  return 84 + 50 * buf.readUInt32LE(80) <= buf.length;
}

module.exports = { makeUploader, makeStlUploader, looksLikeStl, STL_MAX_MB };
