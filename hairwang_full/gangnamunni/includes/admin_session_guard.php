<?php
/**
 * 관리자 세션 실시간 검증 (2026-10-16)
 *
 * 관리자 세션($_SESSION['ad_admin_*'])은 로그인 시점의 스냅샷이다. 계정이 삭제·비활성화되거나
 * 역할/소속 병원이 바뀌거나 비밀번호가 바뀌어도 세션은 그대로 남아 있었다.
 * 이 파일은 현재 세션을 DB(gangnamunni_admins)의 현재 행과 대조하고, 어긋나면 관리자 키를 지운다.
 *
 * 사용: session_start() 직후
 *   require_once __DIR__ . '/includes/admin_session_guard.php'; sb_admin_session_guard();
 * check_admin_login()(admin_auth.php)도 내부적으로 sb_admin_session_guard() 를 쓴다.
 *
 * 의존성 없음(admin_auth.php 를 로드하지 않음) — 함수명 충돌을 피하려고 sb_ 접두사 사용.
 */

/** 요청당 1회 연결. 연결 불가면 null. */
function sb_admin_db() {
    static $db = null;
    if ($db !== null) return $db ?: null;
    if (!empty($GLOBALS['connect']) && $GLOBALS['connect'] instanceof mysqli) {
        return $GLOBALS['connect'];
    }
    if (!defined('G5_MYSQL_HOST')) {
        $cfg = dirname(__DIR__, 2) . '/dbconfig.php';
        if (is_file($cfg)) {
            require_once $cfg;
            // 함수 스코프에서 로드됐어도 dbconfig 의 전역 변수를 쓰는 페이지가 깨지지 않도록 전역으로 내보낸다.
            foreach (array('_DB_HOST', '_DB_PORT', '_DB_USER', '_DB_PASSWORD', '_DB_NAME', '_override_file') as $v) {
                if (isset($$v) && !isset($GLOBALS[$v])) $GLOBALS[$v] = $$v;
            }
        }
    }
    if (!defined('G5_MYSQL_HOST')) { $db = false; return null; }
    try {
        $db = @mysqli_connect(
            G5_MYSQL_HOST,
            defined('G5_MYSQL_USER') ? G5_MYSQL_USER : '',
            defined('G5_MYSQL_PASSWORD') ? G5_MYSQL_PASSWORD : '',
            defined('G5_MYSQL_DB') ? G5_MYSQL_DB : '',
            defined('G5_MYSQL_PORT') ? (int) G5_MYSQL_PORT : 3306
        ) ?: false;
        if ($db) mysqli_set_charset($db, 'utf8mb4');
    } catch (Throwable $e) {
        $db = false;
    }
    return $db ?: null;
}

/**
 * @return array|false|null  array = 현재 행, false = 계정 없음(삭제됨), null = 확인 불가
 */
function sb_admin_live_row($admin_id, $connect = null) {
    static $cache = array();
    $admin_id = (int) $admin_id;
    if ($admin_id <= 0) return false;
    if (array_key_exists($admin_id, $cache)) return $cache[$admin_id];

    $db = ($connect instanceof mysqli) ? $connect : sb_admin_db();
    if (!$db) return null;

    $row = null;
    try {
        // SELECT * — cred_epoch 컬럼 미적용 환경에서도 동작
        $stmt = mysqli_prepare($db, "SELECT * FROM gangnamunni_admins WHERE id = ? LIMIT 1");
        if ($stmt) {
            mysqli_stmt_bind_param($stmt, 'i', $admin_id);
            if (mysqli_stmt_execute($stmt)) {
                $r = mysqli_fetch_assoc(mysqli_stmt_get_result($stmt));
                $row = $r ? $r : false;
            }
            mysqli_stmt_close($stmt);
        }
    } catch (Throwable $e) {
        return null;
    }
    if ($row === null) return null;
    $cache[$admin_id] = $row;
    return $row;
}

/**
 * 새 관리자 로그인(NestJS/Next)을 쓰는지 — Apache `SetEnv ADMIN_NEST_LOGIN 1` (기본 꺼짐).
 * 켜면: 로그인은 /admin-next/login 에서만 하고, 거기서 만든 세션(쿠키 sb_admin_sid)으로 이 PHP 관리자도 열린다.
 */
function sb_nest_login_on() {
    $v = getenv('ADMIN_NEST_LOGIN');
    if ($v === false || $v === '') $v = $_SERVER['ADMIN_NEST_LOGIN'] ?? ($_SERVER['REDIRECT_ADMIN_NEST_LOGIN'] ?? '');
    return (string) $v === '1';
}

/** 새 로그인 세션의 쿠키 → SHA-256 해시(DB 에는 해시만 있다). 쿠키가 없거나 형식이 다르면 ''. */
function sb_nest_cookie_hash() {
    $t = $_COOKIE['sb_admin_sid'] ?? '';
    if (!is_string($t) || !preg_match('/^[A-Za-z0-9_-]{43}$/', $t)) return '';
    return hash('sha256', $t);
}

/** 새 로그인의 "가만히 있으면 끊기는" 시간(초) — admin-api 의 ADMIN_SESSION_IDLE_HOURS 와 같은 값(기본 24시간). */
function sb_nest_idle_seconds() {
    $h = getenv('ADMIN_SESSION_IDLE_HOURS');
    if ($h === false || $h === '') $h = $_SERVER['ADMIN_SESSION_IDLE_HOURS'] ?? 24;
    $h = (float) $h;
    if ($h <= 0) $h = 24;
    return (int) round($h * 3600);
}

/**
 * 새 로그인 세션 한 건 + 그 계정(gangnamunni_admins 전체 열). 유효(폐기·만료·유휴 초과·계정 비활성·비밀번호 세대 불일치 아님)할 때만 행을 돌려준다.
 * @return array|false|null  array = 유효, false = 무효, null = 확인 불가(DB 오류)
 */
function sb_nest_session_row($hash, $db) {
    if (!is_string($hash) || $hash === '' || !$db) return null;
    try {
        $stmt = mysqli_prepare($db,
            "SELECT s.id AS nest_id, (s.last_seen_at < NOW() - INTERVAL 5 MINUTE) AS nest_stale, a.*
               FROM gangnamunni_admin_sessions s
               JOIN gangnamunni_admins a ON a.id = s.admin_id
              WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > NOW()
                AND s.last_seen_at > NOW() - INTERVAL ? SECOND
                AND a.is_active = 1 AND s.cred_epoch = a.cred_epoch
              LIMIT 1");
        if (!$stmt) return null;
        $idle = sb_nest_idle_seconds();
        mysqli_stmt_bind_param($stmt, 'si', $hash, $idle);
        if (!mysqli_stmt_execute($stmt)) { mysqli_stmt_close($stmt); return null; }
        $row = mysqli_fetch_assoc(mysqli_stmt_get_result($stmt));
        mysqli_stmt_close($stmt);
        return $row ? $row : false;
    } catch (Throwable $e) {
        return null;
    }
}

/** 마지막 활동 시각 갱신(5분에 한 번이면 충분 — 유휴 한도가 시간 단위). */
function sb_nest_touch($db, $nest_id) {
    try {
        $stmt = mysqli_prepare($db, "UPDATE gangnamunni_admin_sessions SET last_seen_at = NOW() WHERE id = ?");
        if ($stmt) {
            $nest_id = (int) $nest_id;
            mysqli_stmt_bind_param($stmt, 'i', $nest_id);
            mysqli_stmt_execute($stmt);
            mysqli_stmt_close($stmt);
        }
    } catch (Throwable $e) {
    }
}

/** 관리자 키만 제거(같은 세션의 그누보드 회원 로그인은 유지). */
function sb_admin_session_clear($reason = '') {
    $id = (int) ($_SESSION['ad_admin_id'] ?? 0);
    foreach (array_keys($_SESSION) as $k) {
        if (strpos((string) $k, 'ad_admin_') === 0) unset($_SESSION[$k]);
    }
    unset($_SESSION['ad_cred_epoch'], $_SESSION['partner_hospital_id']);
    if ($reason !== '') {
        error_log('[admin-session-revoked] admin_id=' . $id . '; reason=' . preg_replace('/[^a-z_]/', '', $reason));
    }
}

/**
 * 현재 세션의 관리자 로그인이 아직 유효한지 DB 와 대조한다.
 * 무효면 관리자 키를 지우고 false. 관리자 세션이 아니면 false. 유효(또는 DB 확인 불가)면 true.
 */
function sb_admin_session_guard($connect = null) {
    // session_write_close() 이후에도 $_SESSION 이 남아 있으면 검사한다(결과만 반환, 저장은 안 됨).
    if (!isset($_SESSION) || !is_array($_SESSION)) return false;
    if (!isset($_SESSION['ad_admin_logged_in']) || $_SESSION['ad_admin_logged_in'] !== true) return false;

    // 같은 요청에서 같은 세션은 한 번만 검사
    static $checked = array();
    $sid = session_name() . ':' . session_id();
    if (isset($checked[$sid])) return $checked[$sid];

    if (empty($_SESSION['ad_admin_id'])) {
        sb_admin_session_clear('no_admin_id');
        return $checked[$sid] = false;
    }

    $row = sb_admin_live_row($_SESSION['ad_admin_id'], $connect);
    if ($row === null) {
        // DB 확인 불가 — 일시적 장애로 전원 로그아웃되지 않도록 통과(캐시하지 않음)
        return true;
    }

    $reason = '';
    if ($row === false) {
        $reason = 'deleted';
    } elseif (array_key_exists('is_active', $row) && (int) $row['is_active'] !== 1) {
        $reason = 'inactive';
    } elseif ((string) ($row['role'] ?? '') !== (string) ($_SESSION['ad_admin_role'] ?? '')) {
        $reason = 'role_changed';
    } elseif ((int) ($row['hospital_id'] ?? 0) !== (int) ($_SESSION['ad_admin_hospital_id'] ?? 0)) {
        $reason = 'hospital_changed';
    } elseif (array_key_exists('cred_epoch', $row) && (int) ($_SESSION['ad_cred_epoch'] ?? 0) !== (int) $row['cred_epoch']) {
        $reason = 'cred_epoch'; // 비밀번호 변경(임시 비밀번호 발급 포함)
    }

    if ($reason !== '') {
        sb_admin_session_clear($reason);
        return $checked[$sid] = false;
    }

    // 새 로그인(Nest)에서 이어받은 세션은 그 세션이 살아 있는 동안만 유효하다(그쪽에서 로그아웃·만료·비밀번호 변경이면 여기서도 끊긴다).
    if (!empty($_SESSION['ad_admin_nest_sid']) && sb_nest_login_on()) {
        $nest_db = ($connect instanceof mysqli) ? $connect : sb_admin_db();
        $nest = sb_nest_session_row((string) $_SESSION['ad_admin_nest_sid'], $nest_db);
        if ($nest === false) {
            sb_admin_session_clear('nest_revoked');
            return $checked[$sid] = false;
        }
        if (is_array($nest) && (int) ($nest['nest_stale'] ?? 0) === 1) sb_nest_touch($nest_db, $nest['nest_id']);
    }

    // 권한에 영향 없는 표시용 필드는 최신값으로 동기화
    if (array_key_exists('name', $row)) $_SESSION['ad_admin_name'] = $row['name'];
    if (array_key_exists('hospital_name', $row)) $_SESSION['ad_admin_hospital_name'] = (string) $row['hospital_name'];
    if (array_key_exists('permissions', $row)) $_SESSION['ad_admin_permissions'] = json_decode($row['permissions'] ?? '{}', true) ?: [];

    return $checked[$sid] = true;
}
