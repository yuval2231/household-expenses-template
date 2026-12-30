#!/bin/sh
# מריץ את Chromium כמשתמש בלי הרשאות, שלא יכול לקרוא את /data או את הסודות של השרת
if [ "$1" = "--check" ]; then set -- true; else set -- /usr/bin/chromium "$@"; fi
exec setpriv --reuid="$BROWSER_UID" --regid="$BROWSER_UID" --clear-groups --no-new-privs "$@"
