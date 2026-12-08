# The virtual browser of the browser-automation skill as one image (references/virtual-browser.md): Playwright's own
# image, which has Chromium with a window, its libraries and fonts, Xvfb and Node; the programs that show a display
# as a web page; the Playwright library of the same version for the scripts; and the launcher as the entry.
#
#   docker build -t nouride-virtual-browser -f virtual_browser.Dockerfile .      (in this folder)
FROM mcr.microsoft.com/playwright:v1.65.2-noble
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      xauth fluxbox x11vnc novnc websockify && rm -rf /var/lib/apt/lists/*
WORKDIR /work
RUN npm init -y >/dev/null && npm i --save-exact playwright-core@1.65.2
# What a script started in here reads: the profile mounted for it, and a window, on the display `run` gives it.
RUN mkdir .playwright && echo '{ "browser": { "browserName": "chromium", "launchOptions": { "headless": false } } }' > .playwright/cli.config.json
ENV BROWSER_PROFILE=/profile
# The launcher refuses to run in here as root: the profile's files would be root's on the machine.
ENV VIRTUAL_BROWSER_IMAGE=1
# The skill's page reader, for a signed-in page read in one line.
COPY read_page.mjs /work/read_page.mjs
COPY virtual_browser.sh /usr/local/bin/virtual-browser
RUN chmod 755 /usr/local/bin/virtual-browser
# Run as the agent's own user (--user), which has no home in the image.
ENV HOME=/tmp
ENTRYPOINT ["/usr/local/bin/virtual-browser"]
