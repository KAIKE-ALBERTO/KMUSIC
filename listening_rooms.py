import json
import re
import secrets
import time

from flask import g, jsonify, request


def install_listening_rooms(bp, db, authorized, failure):
    ttl = 900
    token_format = re.compile(r"[A-Za-z0-9_-]{22}")
    with db() as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS listening_rooms (
            id TEXT PRIMARY KEY, invite TEXT UNIQUE NOT NULL, host INTEGER UNIQUE NOT NULL,
            guest INTEGER, state TEXT, updated REAL NOT NULL, expires REAL NOT NULL
        )""")

    def snapshot(row, now):
        result = dict(id=row["id"], role="host" if row["host"] == g.kmusic_user["id"] else "guest",
                      guest=bool(row["guest"]), serverTime=now, updated=row["updated"],
                      playback=json.loads(row["state"]) if row["state"] else None)
        if result["role"] == "host":
            result["invite"] = row["invite"]
        return jsonify(result)

    def member_room(conn, id, now):
        uid = g.kmusic_user["id"]
        return conn.execute(
            "SELECT * FROM listening_rooms WHERE id=? AND expires>? AND (host=? OR guest=?)",
            (id, now, uid, uid)).fetchone()

    def playback_payload():
        if not request.content_length or request.content_length > 4096:
            return None
        raw = request.get_json(silent=True)
        if not isinstance(raw, dict) or type(raw.get("playing")) is not bool:
            return None
        pos = raw.get("position")
        if type(pos) not in (int, float) or not 0 <= pos <= 86400:
            return None
        track = raw.get("track")
        if track is not None:
            if not isinstance(track, dict) or not isinstance(track.get("videoId"), str) or not re.fullmatch(r"[A-Za-z0-9_-]{11}", track["videoId"]):
                return None
            if any(not isinstance(track.get(k), str) for k in ("title", "artist")):
                return None
            track = {k: track[k][:180] for k in ("videoId", "title", "artist")}
        if raw["playing"] and track is None:
            return None
        return dict(track=track, playing=raw["playing"], position=pos)

    @bp.post("/api/listening-rooms")
    @authorized
    def create_listening_room():
        now, uid = time.time(), g.kmusic_user["id"]
        id, invite = secrets.token_urlsafe(16), secrets.token_urlsafe(16)
        with db() as conn:
            conn.execute("DELETE FROM listening_rooms WHERE expires<=? OR host=?", (now, uid))
            conn.execute("UPDATE listening_rooms SET guest=NULL WHERE guest=?", (uid,))
            conn.execute("INSERT INTO listening_rooms VALUES(?,?,?,NULL,NULL,?,?)",
                         (id, invite, uid, now, now + ttl))
            return snapshot(member_room(conn, id, now), now)

    @bp.post("/api/listening-rooms/join")
    @authorized
    def join_listening_room():
        if not request.content_length or request.content_length > 512:
            return failure("Convite inválido.")
        data = request.get_json(silent=True)
        invite = data.get("invite") if isinstance(data, dict) else None
        if not isinstance(invite, str) or not token_format.fullmatch(invite):
            return failure("Convite inválido.")
        now, uid = time.time(), g.kmusic_user["id"]
        with db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            room = conn.execute("SELECT * FROM listening_rooms WHERE invite=? AND expires>?", (invite, now)).fetchone()
            if not room:
                return failure("Convite expirado ou sala encerrada.", 404)
            if room["host"] == uid:
                return snapshot(room, now)
            if room["guest"] is not None and room["guest"] != uid:
                return failure("A sala já está cheia.", 409)
            conn.execute("DELETE FROM listening_rooms WHERE host=?", (uid,))
            conn.execute("UPDATE listening_rooms SET guest=NULL WHERE guest=? AND id<>?", (uid, room["id"]))
            conn.execute("UPDATE listening_rooms SET guest=? WHERE id=?", (uid, room["id"]))
            return snapshot(member_room(conn, room["id"], now), now)

    @bp.route("/api/listening-rooms/<id>", methods=["GET", "PATCH", "DELETE"])
    @authorized
    def listening_room(id):
        now, uid = time.time(), g.kmusic_user["id"]
        with db() as conn:
            if request.method != "GET":
                conn.execute("BEGIN IMMEDIATE")
            room = member_room(conn, id, now)
            if not room:
                return failure("A sala foi encerrada ou expirou.", 404)
            if request.method == "PATCH":
                if room["host"] != uid:
                    return failure("A reprodução é controlada pelo anfitrião.", 403)
                state = playback_payload()
                if state is None:
                    return failure("Estado de reprodução inválido.")
                conn.execute("UPDATE listening_rooms SET state=?,updated=?,expires=? WHERE id=?",
                             (json.dumps(state), now, now + ttl, id))
                room = member_room(conn, id, now)
            elif request.method == "DELETE":
                if room["host"] == uid:
                    conn.execute("DELETE FROM listening_rooms WHERE id=?", (id,))
                else:
                    conn.execute("UPDATE listening_rooms SET guest=NULL WHERE id=?", (id,))
                return jsonify(ok=True)
            return snapshot(room, now)
