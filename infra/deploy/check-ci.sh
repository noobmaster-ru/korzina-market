#!/usr/bin/env bash
# Ручной выпуск: полный push CI + публикация всех четырёх образов для точного SHA.
set -Eeuo pipefail
branch="${1:?main или dev}" sha="${2:?полный SHA}"
[[ "$branch" == main || "$branch" == dev ]] && [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || exit 2
repo="${GITHUB_REPOSITORY:?}"
runs="$(gh api --method GET "repos/$repo/actions/workflows/ci.yml/runs" -f head_sha="$sha" -f branch="$branch" -f event=push -f per_page=100)"
while IFS= read -r id; do
  [[ -n "$id" ]] || continue
  jobs="$(gh api --paginate "repos/$repo/actions/runs/$id/jobs?filter=latest&per_page=100" --jq '.jobs[] | {name, conclusion}')"
  if jq -se '. as $jobs | ["проверки CI", "образ api", "образ bot", "образ worker", "образ caddy"] | all(.[]; . as $name | any($jobs[]; .name == $name and .conclusion == "success"))' <<<"$jobs" >/dev/null; then
    printf 'CI %s: проверки и образы готовы\n' "$id"
    exit 0
  fi
done < <(jq -r '.workflow_runs[] | select(.status == "completed" and .conclusion == "success") | .id' <<<"$runs")
printf 'Нет успешного push CI %s со всеми образами для SHA %s\n' "$branch" "$sha" >&2
exit 1
