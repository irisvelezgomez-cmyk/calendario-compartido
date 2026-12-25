// El frontend ya está empaquetado de forma estática en dist/ y electron/main.js
// solo usa módulos integrados de Node y Electron, por lo que no se necesitan
// dependencias de node_modules dentro de app.asar.
module.exports = async function beforeBuild() {
  return false;
};
