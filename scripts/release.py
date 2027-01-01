"""Build a committed revision, stage it without traffic, or route to a named revision."""
import argparse
import os
import re
import subprocess
import time

import requests


def git(*args):
    return subprocess.check_output(["git", *args])


def api(url, method="GET", **kwargs):
    response = requests.request(method, url, headers=headers, timeout=60, **kwargs)
    if not response.ok:
        raise SystemExit(f"{method} {url.split('?')[0]} failed ({response.status_code})")
    return response.json()


def build():
    subprocess.run(["node", "scripts/check-hygiene.mjs"], check=True)
    if git("status", "--porcelain"):
        raise SystemExit("Commit or isolate outstanding changes before building.")
    sha = git("rev-parse", "HEAD").decode().strip()
    bucket = f"{project}-releases-{region}"
    src = api(f"https://storage.googleapis.com/upload/storage/v1/b/{bucket}/o",
              "POST", params={"uploadType": "media", "name": f"releases/{sha}-{time.time_ns()}.tar.gz"},
              data=git("archive", "--format=tar.gz", sha))
    image = f"{registry}:{sha}"
    spec = {
        "source": {"storageSource": {"bucket": bucket, "object": src["name"], "generation": src["generation"]}},
        "serviceAccount": f"projects/{project}/serviceAccounts/release-build@{project}.iam.gserviceaccount.com",
        "steps": [{"name": "gcr.io/cloud-builders/docker", "args": ["build", "-t", image, "."]}],
        "logsBucket": f"gs://{bucket}/buildlogs", "options": {"logging": "GCS_ONLY"},
        "images": [image], "timeout": "900s",
    }
    build_id = api(builds, "POST", json=spec)["metadata"]["build"]["id"]
    print("Build", build_id, flush=True)
    while True:
        result = api(f"{builds}/{build_id}")
        if result["status"] not in ("QUEUED", "WORKING", "PENDING"):
            break
        time.sleep(10)
    if result["status"] != "SUCCESS":
        raise SystemExit(f"Check gs://{bucket}/buildlogs/log-{build_id}.txt")
    print("Ready to stage", build_id)


def traffic(revision, percent=100):
    return {"type": "TRAFFIC_TARGET_ALLOCATION_TYPE_REVISION", "revision": revision, "percent": percent}


def wait(op):
    while not op.get("done"):
        time.sleep(4)
        op = api(run + op["name"])
    if op.get("error"):
        raise SystemExit("Cloud Run update failed. Check revision events.")


def sync_jobs(revision):
    service = api(url)
    if not any(t.get("percent") == 100 and t["revision"] == revision for t in service["trafficStatuses"]):
        raise SystemExit("Choose the serving revision.")
    image = api(url + "/revisions/" + revision)["containers"][0]["image"]
    if not image.startswith(registry + "@sha256:"):
        raise SystemExit("Expected a release image pinned by digest.")
    for job in ["media-backup", "review-worker"]:
        endpoint = run + loc + "/jobs/" + job
        current = api(endpoint)
        container = current["template"]["template"]["containers"][0]
        if container["image"] != image:
            container["image"] = image
            wait(api(endpoint, "PATCH", params={"updateMask": "template"}, json={
                k: current[k] for k in ("name", "etag", "template")
            }))
        if api(endpoint)["template"]["template"]["containers"][0]["image"] != image:
            raise SystemExit(f"Check image for {job}")
        print(job, "matches", revision)


def update(action, target):
    service = api(url)
    live = next(t["revision"] for t in service["trafficStatuses"] if t.get("percent") == 100)
    print("Previous revision", live, flush=True)
    patch = {"name": service["name"], "etag": service["etag"]}
    if action == "stage":
        result = api(f"{builds}/{target}")
        if result["status"] != "SUCCESS" or not result["images"][0].startswith(registry + ":"):
            raise SystemExit("Expected a successful app build.")
        template = service["template"]
        template.pop("revision", None)
        container = template["containers"][0]
        for field in ["sourceCode", "baseImageUri", "command", "args"]:
            container.pop(field, None)
        container["image"] = registry + "@" + result["results"]["images"][0]["digest"]
        template["serviceAccount"] = f"web-runtime@{project}.iam.gserviceaccount.com"
        env = {v["name"]: v for v in container["env"]}
        for key in ("MONTHLY_GEMINI_GBP", "PROJECT_ALERT_GBP", "SHARED_CREDIT_GBP",
                    "SHARED_CREDIT_AS_OF", "GBP_PER_USD"):
            if key in os.environ:
                env[key] = {"name": key, "value": os.environ[key]}
        container["env"] = list(env.values())
        template["maxInstanceRequestConcurrency"] = 12
        template["scaling"] = {"maxInstanceCount": 4}
        container["resources"]["limits"]["memory"] = "1Gi"
        patch.update(template=template, traffic=[traffic(live), {
            "type": "TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST", "tag": "candidate", "percent": 0}])
    else:
        if not target.startswith(name + "-"):
            raise SystemExit("Expected a revision of this service.")
        patch["traffic"] = [traffic(target)]
    mask = ",".join(k for k in patch if k not in ("name", "etag"))
    op = api(url, "PATCH", params={"updateMask": mask}, json=patch)
    wait(op)
    current = api(url)
    print("Latest ready", current["latestReadyRevision"].split("/")[-1])
    print("Traffic", current["trafficStatuses"])
    expected = live if action == "stage" else target
    if not any(t.get("percent") == 100 and t["revision"] == expected for t in current["trafficStatuses"]):
        raise SystemExit("Traffic has not converged. Check Cloud Run before continuing.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["build", "stage", "route", "sync-jobs"])
    parser.add_argument("target", nargs="?")
    args = parser.parse_args()
    if args.action != "build" and not re.fullmatch("[a-z0-9-]+", args.target or ""):
        parser.error("Supply a build ID or revision name.")
    project = os.environ["GOOGLE_CLOUD_PROJECT"]
    name = "meaning-machine"
    region = "us-east1"
    loc = f"projects/{project}/locations/{region}"
    builds = f"https://cloudbuild.googleapis.com/v1/{loc}/builds"
    registry = f"{region}-docker.pkg.dev/{project}/app/web"
    run = "https://run.googleapis.com/v2/"
    url = run + loc + "/services/" + name
    headers = {"Authorization": "Bearer " + os.environ["GOOGLE_OAUTH_ACCESS_TOKEN"], "x-goog-user-project": project}
    if args.action == "build":
        build()
    elif args.action == "sync-jobs":
        sync_jobs(args.target)
    else:
        update(args.action, args.target)
