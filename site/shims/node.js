// Files, paths, email and push do nothing in the demo.
export const promisify = (f) => (...a) => new Promise((ok, no) => f(...a, (e, v) => (e ? no(e) : ok(v))));
export const resolve = (...a) => a.join('/'), join = resolve, dirname = (p) => p, mkdirSync = () => {}, existsSync = () => false, readdirSync = () => [];
export const setVapidDetails = () => {}, sendNotification = async () => {}, createTransport = () => null;
export default { resolve, join, dirname, mkdirSync, existsSync, readdirSync, createTransport };
