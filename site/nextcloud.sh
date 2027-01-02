#!/usr/bin/env bash
# Install or update this app in your own Nextcloud, on the server itself (docs/nextcloud.md):
#   curl -fsSL https://bvweerd.github.io/home_electrical_plans/site/nextcloud.sh | sudo bash
# Another place than the usual ones: … | sudo bash -s -- /path/to/nextcloud      (the folder with occ)
#                                    … | sudo bash -s -- --container <name>      (Docker or Podman)
#   --package <file>   a package you made yourself (npm run nextcloud) in place of the published one
set -euo pipefail
APP=home_electrical_plans
PACKAGE_URL=https://github.com/bvweerd/home_electrical_plans/releases/download/nextcloud/home_electrical_plans.tar.gz

stop() { echo "✗ $*" >&2; exit 1; }

# What happens inside the server, as the user of the web server, in the folder with occ; the package comes on stdin.
# The old app stays until the new one is in place, and comes back when something fails.
INSIDE='set -eu
app=$1
stop() { echo "✗ $*" >&2; exit 1; }
occ() { php occ --no-ansi "$@"; }
status() { occ status --output=json | php -r '\''$s = json_decode(trim(stream_get_contents(STDIN)), true); echo json_encode($s[$argv[1]] ?? null);'\'' "$1"; }
case "$(status installed)" in
  true) ;;
  false) stop "this Nextcloud is not installed yet" ;;
  *) occ status 2>&1 | head -4 >&2; stop "php occ does not work here (as $(id -un)): see the message above" ;;
esac
[ "$(status needsDbUpgrade)" = false ] || stop "this Nextcloud waits for an update of its own: finish that first (php occ upgrade)"
old=$(occ app:getpath "$app" 2>/dev/null) || old=
if [ -n "$old" ] && [ -d "$old" ]; then
  if [ -L "$old" ] || [ -e "$old/.git" ]; then stop "$old is a link or a git checkout: update it there"; fi
  to=$(dirname "$old")
else
  old=
  to=$(occ config:system:get apps_paths --output=json 2>/dev/null | php -r '\''foreach (json_decode(stream_get_contents(STDIN), true) ?: [["path" => getcwd() . "/apps", "writable" => true]] as $p) if (($p["writable"] ?? false) && is_writable($p["path"])) { echo $p["path"]; break; }'\'')
  [ -n "$to" ] || stop "no folder for apps that $(id -un) may write in"
fi
[ -w "$to" ] || stop "$(id -un) may not write in $to"
new="$to/.$app.new" back="$to/.$app.old"
rm -rf "$new" "$back"; mkdir "$new"
placed=
undo() {
  rm -rf "$new"
  if [ -n "$placed" ]; then rm -rf "${to:?}/$app"; fi
  if [ -d "$back" ]; then mv "$back" "$to/$app"; echo "✗ not updated: the version you had is back" >&2; else echo "✗ not installed; nothing was changed" >&2; fi
}
trap undo EXIT
tar xzf - -C "$new" || stop "the package is damaged or incomplete"
grep -q "<id>$app</id>" "$new/$app/appinfo/info.xml" || stop "the package is not $app"
php -r '\''$n = simplexml_load_file($argv[1])->dependencies->nextcloud; $v = (int) $argv[2]; if ($v < (int) $n["min-version"] || $v > (int) $n["max-version"]) { fwrite(STDERR, "✗ this package is for Nextcloud {$n["min-version"]} to {$n["max-version"]}, this is $v\n"); exit(1); }'\'' "$new/$app/appinfo/info.xml" "$(status version | tr -d "\"")"
[ -z "$old" ] || mv "$old" "$back"
placed=1; mv "$new/$app" "$to/$app"; rmdir "$new"
if [ "$(status needsDbUpgrade)" = true ]; then occ upgrade; fi
# only when it is off: enabling again would lift a limit to groups
case "$(occ config:app:get "$app" enabled 2>/dev/null || echo no)" in no|"") occ app:enable "$app" ;; esac
occ app:list --enabled --output=json | grep -q "\"$app\"" || stop "Nextcloud did not switch the app on: see the message above"
trap - EXIT; rm -rf "$back"
echo "✓ $app $([ -n "$old" ] && echo updated || echo installed) in $to"'

main() {
  local dir='' container='' package='' engine='' owner c d
  while [ $# -gt 0 ]; do
    case $1 in
      --container) container=${2:?name of the container}; shift 2 ;;
      --package) package=${2:?file}; shift 2 ;;
      -*) stop "unknown option $1" ;;
      *) dir=$1; shift ;;
    esac
  done
  if command -v docker >/dev/null; then engine=docker; elif command -v podman >/dev/null; then engine=podman; fi
  [ -z "$container" ] || [ -n "$engine" ] || stop "--container needs Docker or Podman"
  # where is it? on the machine itself, else in a container that has occ and php
  local FIND='for d in /var/www/html /app/www/public /var/www/nextcloud; do if [ -f "$d/occ" ] && command -v php >/dev/null; then echo "$d"; exit 0; fi; done; exit 1'
  if [ -z "$dir$container" ]; then
    for d in /var/www/nextcloud /var/www/html /var/www/html/nextcloud /usr/share/nginx/nextcloud /srv/http/nextcloud /srv/www/nextcloud /opt/nextcloud; do if [ -f "$d/occ" ]; then dir=$d; break; fi; done
  fi
  if [ -z "$dir" ] && [ -n "$engine" ]; then
    if [ -z "$container" ]; then
      local found=()
      # several containers of one Nextcloud (web, cron) have the same address in config.php: the first is enough
      local seen=' ' id
      for c in $("$engine" ps --format '{{.Names}}' 2>/dev/null); do
        d=$("$engine" exec "$c" sh -c "$FIND" 2>/dev/null) || continue
        id=$("$engine" exec "$c" sh -c "grep -m1 instanceid '$d/config/config.php'" 2>/dev/null | tr -d ' ') || id=$c
        case $seen in *" $id "*) ;; *) seen="$seen$id "; found+=("$c") ;; esac
      done
      [ ${#found[@]} -le 1 ] || stop "more than one Nextcloud (${found[*]}): choose with --container <name>"
      container=${found[0]:-}
    fi
    [ -z "$container" ] || dir=$("$engine" exec "$container" sh -c "$FIND") || stop "no Nextcloud in container $container"
  fi
  [ -n "$dir" ] || stop "no Nextcloud found here. Give the folder with occ, or --container <name>$([ "$(id -u)" = 0 ] || echo '; without sudo Docker may be out of sight')"

  if [ -z "$package" ]; then
    tmp=$(mktemp); trap 'rm -f "$tmp"' EXIT; package=$tmp
    curl -fsSL --retry 3 "$PACKAGE_URL" -o "$package" || stop "could not download $PACKAGE_URL"
    # the checksum published beside it: a package that is damaged on the way, or replaced without it, is not installed
    sum=$(curl -fsSL --retry 3 "$PACKAGE_URL.sha256" 2>/dev/null | cut -d' ' -f1) || sum=
    if [ -z "$sum" ]; then echo "! no checksum published for this package: not verified" >&2
    elif [ "$(sha256sum "$package" | cut -d' ' -f1)" != "$sum" ]; then stop "the package is not the one that was published (checksum): try again in a few minutes"; fi
  fi
  [ -r "$package" ] || stop "no package $package"
  package=$(realpath "$package")

  if [ -n "$container" ]; then
    echo "Nextcloud in container $container"
    owner=$("$engine" exec "$container" stat -L -c %u "$dir/config/config.php")
    "$engine" exec -i -u "$owner" -w "$dir" "$container" sh -c "$INSIDE" sh "$APP" < "$package"
  else
    [ -f "$dir/occ" ] || stop "no occ in $dir"
    echo "Nextcloud in $dir"
    command -v php >/dev/null || stop "php is not on the path of this machine"
    cd "$dir"
    owner=$(stat -L -c %U config/config.php 2>/dev/null) || stop "$dir/config/config.php cannot be read: run it with sudo"
    if [ "$owner" = "$(id -un)" ]; then sh -c "$INSIDE" sh "$APP" < "$package"
    elif [ "$(id -u)" = 0 ]; then runuser -u "$owner" -- sh -c "$INSIDE" sh "$APP" < "$package"
    else stop "run it with sudo: the files belong to $owner"; fi
  fi
}
main "$@"
