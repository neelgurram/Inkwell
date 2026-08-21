// Imported into the generated service worker. Without this, a build that is
// already downloaded can sit in "waiting" indefinitely on an installed app,
// and the device keeps serving a shell from an earlier deploy.
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})
