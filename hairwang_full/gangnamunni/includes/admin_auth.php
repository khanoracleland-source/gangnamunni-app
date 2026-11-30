<?php
require_once __DIR__ . '/admin_session_guard.php';
/**
 * 관리자 인증 시스템
 * DB 기반 로그인/권한 관리
 *
 * gangnamunni_admins 테이블 사용
 * @created 2026-02-11
 */

// 역할별 기본 권한 — 6역할 (플랫폼 4 + 병원 2)
// 병원 부관리자(hospital_sub_admin)·병원 직원(hospital_staff)·직원(staff) 역할은 2026-09-29 제거됨
$ADMIN_ROLE_PERMISSIONS = [
    // === 플랫폼 역할 ===
    'super_admin' => ['*'],
    'admin' => ['treatment_units', 'community_moderation', 'dashboard', 'hospitals', 'hospital_images', 'hospital_treatments', 'hospital_news', 'reviews', 'bookings', 'categories', 'ads', 'ad_slot_manage', 'navigation', 'theme', 'theme_advanced', 'design_mode', 'settings', 'maintenance', 'upgrade', 'members', 'membership', 'faq', 'qna', 'rankings', 'doctor_treatments', 'treatment_packages', 'excel_import', 'excel_export', 'medicines', 'nurses', 'patients', 'pharmacists', 'staffs', 'auto_manual', 'auto_test', 'auto_test_v2', 'hospital_wizard', 'ad_wizard', 'wizard', 'site_settings', 'nav_settings', 'admin_mail', 'mail_templates', 'mail_signatures', 'mail_accounts', 'editor_settings', 'review_wizard', 'approval_queue', 'screenshot_book', 'wizard_guide', 'menu_guide', 'gnuboard_admin', 'notifications', 'fix_log', 'doctors', 'tips', 'events', 'event_entries', 'cpv_settings', 'cpv_wallet', 'cpv_rates', 'cpv_dashboard', 'cpv_settlement', 'dev_ref_cpv', 'dev_ref_confirm', 'dev_ref_qa', 'dev_ref_cpv_qa', 'dev_ref_payment', 'manage_reports', 'grade_permissions', 'admin_manage', 'admin_accounts', 'hospital_landing', 'hospital_apply', 'hospital_apply_status', 'hospital_pending', 'hospital_process', 'hospital_guide', 'site_settings_main', 'booking_revenue'],
    'editor' => ['community_moderation', 'dashboard', 'hospitals', 'hospital_images', 'hospital_treatments', 'reviews', 'bookings', 'categories', 'ads', 'navigation', 'auto_manual', 'auto_test', 'auto_test_v2', 'hospital_wizard', 'ad_wizard', 'wizard', 'site_settings', 'nav_settings', 'review_wizard', 'screenshot_book', 'wizard_guide', 'menu_guide', 'gnuboard_admin', 'notifications', 'fix_log', 'doctors', 'tips', 'events'],
    'viewer' => ['dashboard', 'hospital_images'],

    // === 병원 역할 (hospital_id 기반 격리) ===
    'hospital_super_admin' => ['dashboard', 'hospitals', 'hospital_images', 'hospital_treatments', 'hospital_news', 'doctor_treatments', 'treatment_packages', 'doctors', 'nurses', 'patients', 'pharmacists', 'staffs', 'medicines', 'reviews', 'bookings', 'consultations', 'events', 'event_entries', 'notifications', 'tips', 'categories', 'ads', 'partner_hospital', 'partner_treatments', 'partner_wallet', 'partner_settings', 'partner_ai_settings', 'hospital_stats', 'booking_revenue'],
    'hospital_admin' => ['dashboard', 'hospitals', 'hospital_images', 'hospital_treatments', 'hospital_news', 'doctor_treatments', 'treatment_packages', 'doctors', 'nurses', 'patients', 'pharmacists', 'staffs', 'medicines', 'reviews', 'bookings', 'consultations', 'events', 'event_entries', 'notifications', 'tips', 'categories', 'ads', 'partner_hospital', 'partner_treatments', 'partner_wallet', 'partner_settings', 'partner_ai_settings', 'booking_revenue'],
];

$ADMIN_ROLE_LABELS = [
    'super_admin' => '최고관리자',
    'admin' => '관리자',
    'editor' => '에디터',
    'viewer' => '뷰어',
    'hospital_super_admin' => '병원 최고관리자',
    'hospital_admin' => '병원 관리자',
];

// 역할 그룹 분류
$ADMIN_ROLE_GROUPS = [
    'platform' => ['super_admin', 'admin', 'editor', 'viewer'],
    'hospital' => ['hospital_super_admin', 'hospital_admin'],
];

/**
 * 병원 등급별 기능 제한 체크
 * @param string $feature_key 기능 키 (banner_ads, treatments, doctors 등)
 * @param int|null $hospital_id 병원 ID
 * @return array ['allowed' => bool, 'max_count' => int|null]
 */
function check_grade_permission($feature_key, $hospital_id = null) {
    global $connect;
    if (!$connect) return ['allowed' => true, 'max_count' => null];

    $hid = $hospital_id ?: ($_SESSION['ad_admin_hospital_id'] ?? null);
    if (!$hid) return ['allowed' => true, 'max_count' => null]; // 플랫폼 관리자는 제한 없음

    $stmt = mysqli_prepare($connect, "SELECT gp.is_allowed, gp.max_count FROM gangnamunni_grade_permissions gp JOIN gangnamunni_hospitals h ON h.ad_grade = gp.ad_grade WHERE h.id = ? AND gp.feature_key = ?");
    if (!$stmt) return ['allowed' => true, 'max_count' => null];
    mysqli_stmt_bind_param($stmt, 'is', $hid, $feature_key);
    mysqli_stmt_execute($stmt);
    $result = mysqli_stmt_get_result($stmt);
    $row = mysqli_fetch_assoc($result);
    mysqli_stmt_close($stmt);

    if (!$row) return ['allowed' => true, 'max_count' => null];
    return ['allowed' => (bool)$row['is_allowed'], 'max_count' => $row['max_count']];
}

/**
 * 현재 관리자가 병원 역할인지
 */
function is_hospital_role() {
    $role = $_SESSION['ad_admin_role'] ?? '';
    return in_array($role, ['hospital_super_admin', 'hospital_admin'], true);
}

/**
 * 현재 관리자가 최고관리자인지 (모든 기능 무제한)
 */
function is_super_admin() {
    return check_admin_login() && (($_SESSION['ad_admin_role'] ?? '') === 'super_admin');
}

/**
 * 현재 관리자가 접근할 수 있는 병원 범위
 * @return int|null  null = 전체 병원(최고관리자, 병원 미배정 플랫폼 관리자)
 *                   >0   = 해당 병원만
 *                   -1   = 소속 병원이 없는 병원 계정 / 미로그인 (fail-closed)
 */
function admin_scoped_hospital_id() {
    if (!check_admin_login()) return -1;
    if (($_SESSION['ad_admin_role'] ?? '') === 'super_admin') return null;
    $hid = (int)($_SESSION['ad_admin_hospital_id'] ?? 0);
    if ($hid > 0) return $hid;
    return is_hospital_role() ? -1 : null;
}

/**
 * 관리자 세션 저장
 * @param mixed $admin
 * @param mixed $connect
 */
function admin_set_session($admin, $connect = null) {
    global $ADMIN_ROLE_PERMISSIONS;
    if (!$admin || empty($admin['id'])) return false;
    // 제거된 역할(부관리자·직원 등)이나 알 수 없는 역할의 계정은 로그인할 수 없다.
    if (!isset($ADMIN_ROLE_PERMISSIONS[$admin['role'] ?? ''])) return false;

    // 세션 고정(session fixation) 방지: 권한이 올라가는 시점에 세션 ID 를 새로 발급한다.
    // 로그인 전 공격자가 심어 둔 세션 ID 가 그대로 관리자 세션이 되지 않도록,
    // 새 ID 발급에 실패하면 로그인 자체를 거부한다(fail-closed). 기존 세션 데이터(그누보드 회원 로그인 등)는 유지된다.
    if (session_status() !== PHP_SESSION_ACTIVE) @session_start();
    if (session_status() !== PHP_SESSION_ACTIVE || !session_regenerate_id(true)) {
        error_log('[admin_set_session] session_regenerate_id failed; admin login refused');
        return false;
    }
    // 로그인 전에 발급(노출)된 CSRF 토큰도 폐기 — 다음 generateCsrfToken() 호출 시 새로 생성된다.
    unset($_SESSION['csrf_token']);

    // 세션에 관리자 정보 저장
    $_SESSION['ad_admin_logged_in'] = true;
    $_SESSION['ad_admin_user'] = $admin['username'];
    $_SESSION['ad_admin_email'] = $admin['email'] ?? '';
    $_SESSION['ad_admin_id'] = $admin['id'];
    // 이 세션이 어느 비밀번호 세대에 속하는지 기록한다(check_admin_login 검사용).
    $_SESSION['ad_cred_epoch'] = array_key_exists('cred_epoch', $admin)
        ? (int) $admin['cred_epoch']
        : (int) (admin_cred_epoch($admin['id'], $connect) ?? 0);
    $_SESSION['ad_admin_name'] = $admin['name'];
    $_SESSION['ad_admin_role'] = $admin['role'];
    $_SESSION['ad_admin_permissions'] = json_decode($admin['permissions'] ?? '{}', true) ?: [];
    // 병원 관리자용 hospital_id
    $_SESSION['ad_admin_hospital_id'] = $admin['hospital_id'] ?? null;
    $_SESSION['ad_admin_hospital_name'] = $admin['hospital_name'] ?? '';
    $_SESSION['partner_hospital_id'] = $admin['hospital_id'] ?? null;

    // 병원 소속은 관리자 관리(admin_admins.php)에서 지정한 hospital_id 만 사용한다.
    // (이전에는 로그인 아이디/이메일과 같은 email 의 병원으로 hospital_id 를 덮어썼으나 제거함)

    // 마지막 로그인 시간 업데이트
    if ($connect) {
        try {
            $ip = $_SERVER['REMOTE_ADDR'] ?? '';
            $update = mysqli_prepare($connect, "UPDATE gangnamunni_admins SET last_login_at = NOW(), last_login_ip = ? WHERE id = ?");
            if ($update) {
                mysqli_stmt_bind_param($update, 'si', $ip, $admin['id']);
                mysqli_stmt_execute($update);
                mysqli_stmt_close($update);
            }
        } catch (Throwable $e) {
            error_log('[admin_set_session] last login update failed: ' . $e->getMessage());
        }
    }

    return true;
}

/**
 * 관리자 계정 조회
 * username/email 및 연결된 Gnuboard mb_id 입력을 허용한다.
 * @param mixed $login
 * @param mixed $connect
 */
function admin_find_by_login($login, $connect) {
    $login = trim($login);
    if ($login === '') return null;

    try {
        $stmt = mysqli_prepare($connect, "SELECT * FROM gangnamunni_admins WHERE username = ? AND is_active = 1 LIMIT 1");
        if ($stmt) {
            mysqli_stmt_bind_param($stmt, 's', $login);
            mysqli_stmt_execute($stmt);
            $admin = mysqli_fetch_assoc(mysqli_stmt_get_result($stmt));
            mysqli_stmt_close($stmt);
            if ($admin) return $admin;
        }

        $stmt = mysqli_prepare($connect, "SELECT * FROM gangnamunni_admins WHERE email = ? AND is_active = 1 LIMIT 1");
        if ($stmt) {
            mysqli_stmt_bind_param($stmt, 's', $login);
            mysqli_stmt_execute($stmt);
            $admin = mysqli_fetch_assoc(mysqli_stmt_get_result($stmt));
            mysqli_stmt_close($stmt);
            if ($admin) return $admin;
        }

        $stmt = mysqli_prepare($connect, "SELECT mb_email FROM g5_member WHERE mb_id = ? OR mb_email = ? LIMIT 1");
        if (!$stmt) return null;

        mysqli_stmt_bind_param($stmt, 'ss', $login, $login);
        mysqli_stmt_execute($stmt);
        $member = mysqli_fetch_assoc(mysqli_stmt_get_result($stmt));
        mysqli_stmt_close($stmt);

        if (empty($member['mb_email'])) return null;

        $email = $member['mb_email'];
        $stmt = mysqli_prepare($connect, "SELECT * FROM gangnamunni_admins WHERE (username = ? OR email = ?) AND is_active = 1 LIMIT 1");
        if (!$stmt) return null;

        mysqli_stmt_bind_param($stmt, 'ss', $email, $email);
        mysqli_stmt_execute($stmt);
        $admin = mysqli_fetch_assoc(mysqli_stmt_get_result($stmt));
        mysqli_stmt_close($stmt);

        return $admin ?: null;
    } catch (Throwable $e) {
        error_log('[admin_find_by_login] ' . $e->getMessage());
        return null;
    }
}

/**
 * 관리자 로그인 처리
 * @param mixed $username
 * @param mixed $password
 * @param mixed $connect
 */
function admin_login($username, $password, $connect) {
    try {
        $admin = admin_find_by_login($username, $connect);

        if (!$admin || !password_verify($password, $admin['password'])) {
            return false;
        }

        return admin_set_session($admin, $connect);
    } catch (Throwable $e) {
        error_log('[admin_login] ' . $e->getMessage());
        return false;
    }
}

/**
 * gangnamunni_admins.g5_mb_id (관리자 ↔ 그누보드 회원 명시적 연결) 컬럼 존재 여부
 * 마이그레이션: sql/admin_sso_member_link.sql
 * @param mixed $connect
 */
function admin_sso_link_ready($connect) {
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $r = $connect ? mysqli_query($connect, "SHOW COLUMNS FROM gangnamunni_admins LIKE 'g5_mb_id'") : false;
        $ready = $r && mysqli_num_rows($r) > 0;
    } catch (Throwable $e) {
        $ready = false;
    }
    return $ready;
}

/**
 * Gnuboard SSO 토큰으로 병원 관리자 세션 자동 생성
 * 관리자 관리에서 명시적으로 연결(g5_mb_id)된 회원만 해당 관리자로 로그인된다.
 * @param mixed $connect
 */
function admin_login_from_sso($connect) {
    if (check_admin_login()) return true;

    try {
        $token = $_COOKIE['sb_sso_token'] ?? '';
        if (empty($token) || strlen($token) !== 64) return false;

        $stmt = mysqli_prepare($connect,
            "SELECT s.g5_mb_id, m.mb_email
               FROM sso_tokens s
          LEFT JOIN g5_member m ON m.mb_id = s.g5_mb_id
              WHERE s.token = ? AND s.expires_at > NOW()
              LIMIT 1"
        );
        if (!$stmt) return false;

        mysqli_stmt_bind_param($stmt, 's', $token);
        mysqli_stmt_execute($stmt);
        $sso = mysqli_fetch_assoc(mysqli_stmt_get_result($stmt));
        mysqli_stmt_close($stmt);

        if (!$sso || empty($sso['g5_mb_id'])) return false;

        $g5_mb_id = (string)$sso['g5_mb_id'];

        // 관리자 ↔ 회원 연결은 gangnamunni_admins.g5_mb_id 로만 판단한다.
        // (이전에는 회원 mb_id/이메일이 관리자 username/email 과 같기만 하면 그 관리자로 로그인되어,
        //  관리자 아이디나 이메일로 가입한 일반 회원이 병원 관리자 세션을 얻을 수 있었다.)
        // 컬럼이 없거나(마이그레이션 전) 연결되지 않은 계정은 SSO 로그인 불가 — 비밀번호 로그인만 가능.
        if (!admin_sso_link_ready($connect)) return false;

        $stmt = mysqli_prepare($connect,
            "SELECT *
               FROM gangnamunni_admins
              WHERE is_active = 1
                AND role IN ('hospital_super_admin', 'hospital_admin')
                AND g5_mb_id = ?
              LIMIT 2"
        );
        if (!$stmt) return false;

        mysqli_stmt_bind_param($stmt, 's', $g5_mb_id);
        mysqli_stmt_execute($stmt);
        $res = mysqli_stmt_get_result($stmt);
        $admin = mysqli_fetch_assoc($res);
        $ambiguous = $admin && mysqli_fetch_assoc($res);
        mysqli_stmt_close($stmt);

        // 정확히 하나의 계정에 대소문자까지 같은 값으로 연결된 경우만 허용 (fail-closed)
        if (!$admin || $ambiguous || !hash_equals((string)$admin['g5_mb_id'], (string)$g5_mb_id)) return false;

        return admin_set_session($admin, $connect);
    } catch (Throwable $e) {
        error_log('[admin_login_from_sso] ' . $e->getMessage());
        return false;
    }
}

/**
 * 관리자 계정의 자격증명 epoch. 비밀번호가 바뀌면 +1 되고, 이전 epoch 를 들고
 * 있는 모든 관리자 세션(다른 기기 포함)이 check_admin_login() 에서 끊긴다.
 * 컬럼이 아직 없는 환경(마이그레이션 전)에서는 항상 0 → 검사가 사실상 비활성.
 * @param mixed $admin_id
 * @param mixed $connect
 */
function admin_cred_epoch($admin_id, $connect = null) {
    $row = admin_live_row($admin_id, $connect);
    // 계정이 없거나(false) 모르는(null) 경우 모두 null — 존재 여부 판단은 check_admin_login() 이 한다.
    if (!is_array($row) || !array_key_exists('cred_epoch', $row)) return null;
    return (int) $row['cred_epoch'];
}

/**
 * 관리자 계정의 현재 DB 상태(요청당 1회 조회, 캐시).
 * @return array|false|null  array = 행, false = 계정이 확실히 없음(삭제됨), null = 확인 불가(연결 없음/오류)
 * @param mixed $admin_id
 * @param mixed $connect
 */
function admin_live_row($admin_id, $connect = null) {
    return sb_admin_live_row($admin_id, $connect);
}

/**
 * 관리자 비밀번호가 바뀌었을 때 그 계정의 모든 세션을 무효화한다.
 * @param mixed $connect
 * @param mixed $admin_id
 */
function admin_revoke_sessions($connect, $admin_id) {
    $admin_id = (int) $admin_id;
    if (!$connect || $admin_id <= 0) return false;

    try {
        $stmt = mysqli_prepare($connect, "UPDATE gangnamunni_admins SET cred_epoch = cred_epoch + 1 WHERE id = ?");
        if ($stmt) {
            mysqli_stmt_bind_param($stmt, 'i', $admin_id);
            $ok = mysqli_stmt_execute($stmt);
            mysqli_stmt_close($stmt);
            if ($ok) return true;
        }
    } catch (Throwable $e) {
    }

    error_log('[admin-revoke-sessions] cred_epoch 갱신 실패 — 마이그레이션 미적용? admin_id=' . $admin_id);
    return false;
}

/**
 * 관리자 세션 강제 종료(관리자 키만 제거 — 같은 세션의 그누보드 회원 로그인은 유지).
 * @param string $reason
 */
function admin_kill_session($reason = '') {
    sb_admin_session_clear($reason === 'no_admin_id' ? '' : $reason);
}

/**
 * 새 관리자 로그인(NestJS/Next)의 세션 쿠키(sb_admin_sid)가 유효하면 그 계정으로 이 PHP 관리자 세션을 만든다.
 * 새 로그인에서 만든 세션으로 기존 관리자 화면도 열기 위한 다리. ADMIN_NEST_LOGIN=1 일 때만 동작하고, 요청당 한 번만 시도한다.
 * 만든 PHP 세션은 새 로그인 세션에 묶여 있어(ad_admin_nest_sid) 그쪽이 끝나면 sb_admin_session_guard() 가 함께 끊는다.
 * @param mixed $connect
 */
function admin_login_from_nest($connect = null) {
    static $tried = false;
    if ($tried) return false;
    $tried = true;
    if (!sb_nest_login_on()) return false;
    $hash = sb_nest_cookie_hash();
    if ($hash === '') return false;
    if (session_status() !== PHP_SESSION_ACTIVE) return false;
    try {
        $db = ($connect instanceof mysqli) ? $connect : sb_admin_db();
        $row = sb_nest_session_row($hash, $db);
        if (!is_array($row)) return false;
        $nest_id = (int) $row['nest_id'];
        $stale = (int) ($row['nest_stale'] ?? 0) === 1;
        unset($row['nest_id'], $row['nest_stale']);
        if (!admin_set_session($row, $db)) return false;
        $_SESSION['ad_admin_nest_sid'] = $hash;
        if ($stale) sb_nest_touch($db, $nest_id);
        return true;
    } catch (Throwable $e) {
        error_log('[admin_login_from_nest] ' . get_class($e));
        return false;
    }
}

/**
 * 로그인 상태 확인
 */
function check_admin_login() {
    global $ADMIN_ROLE_PERMISSIONS;
    if (!isset($_SESSION['ad_admin_logged_in']) || $_SESSION['ad_admin_logged_in'] !== true) {
        // PHP 세션이 없어도 새 로그인(Nest) 세션이 있으면 그것을 이어받는다.
        if (!admin_login_from_nest()) return false;
    }
    // 제거된 역할로 이미 로그인된 세션은 무효화한다.
    if (is_array($ADMIN_ROLE_PERMISSIONS) && !isset($ADMIN_ROLE_PERMISSIONS[$_SESSION['ad_admin_role'] ?? ''])) {
        unset($_SESSION['ad_admin_logged_in'], $_SESSION['ad_admin_role'], $_SESSION['ad_admin_id']);
        return false;
    }
    // 세션은 로그인 시점의 스냅샷이므로 매 요청 DB 의 현재 계정 상태와 대조한다.
    // 계정 삭제·비활성화·역할/소속 병원 변경·비밀번호 변경 → 세션 종료 (includes/admin_session_guard.php)
    if (!sb_admin_session_guard()) return false;
    return true;
}

/**
 * 로그인 필수 (미로그인시 대시보드로 리다이렉트)
 * @param mixed $redirect
 */
function require_admin_login($redirect = null) {
    if (!check_admin_login()) {
        if ($redirect) {
            $url = $redirect;
        } else {
            // 현재 페이지 URL을 return 파라미터로 전달
            $current = basename($_SERVER['PHP_SELF'] ?? 'dashboard.php');
            $qs = $_SERVER['QUERY_STRING'] ?? '';
            $return_page = $current . ($qs ? '?' . $qs : '');
            $url = 'dashboard.php?return=' . urlencode($return_page);
        }
        header('Location: ' . $url);
        exit;
    }
    require_once __DIR__ . '/admin_menu_navigation.php';
    admin_enforce_menu_navigation();
}

/**
 * 현재 관리자 정보
 */
function get_current_admin() {
    return [
        'id' => $_SESSION['ad_admin_id'] ?? 0,
        'username' => $_SESSION['ad_admin_user'] ?? '',
        'name' => $_SESSION['ad_admin_name'] ?? '',
        'role' => $_SESSION['ad_admin_role'] ?? 'viewer',
        'hospital_id' => $_SESSION['ad_admin_hospital_id'] ?? null,
        'hospital_name' => $_SESSION['ad_admin_hospital_name'] ?? '',
        'permissions' => $_SESSION['ad_admin_permissions'] ?? [],
    ];
}

/**
 * 권한 체크
 * 역할 기본값으로만 판단한다 (개별 커스텀 권한 없음)
 * @param mixed $permission
 */
function check_permission($permission) {
    global $ADMIN_ROLE_PERMISSIONS;

    // 최고관리자는 예외 없이 모든 기능에 접근한다.
    if (check_admin_login() && (($_SESSION['ad_admin_role'] ?? '') === 'super_admin')) {
        return true;
    }

    // 관리자/편집자의 예약 페이지 접근은 허용하되, 실제 조회/생성 범위는
    // admin_bookings.php와 admin_appointment_wizard.php에서 소유 병원으로 fail-closed 제한한다.
    if ($permission === 'bookings' && check_admin_login()
        && in_array($_SESSION['ad_admin_role'] ?? '', ['super_admin', 'admin', 'editor'], true)) {
        return true;
    }

    // 관리자/편집자가 병원에 명시적으로 배정된 경우 해당 병원의
    // 매출과 정산 보고서만 조회할 수 있다. 실제 데이터 scope는 각 페이지에서
    // session hospital_id로 fail-closed 적용한다.
    if (in_array($permission, ['booking_revenue', 'cpv_settlement'], true) && check_admin_login()) {
        $role = $_SESSION['ad_admin_role'] ?? '';
        if ($role === 'super_admin') return true;
        return in_array($role, ['admin', 'editor', 'hospital_super_admin', 'hospital_admin'], true)
            && (int)($_SESSION['ad_admin_hospital_id'] ?? 0) > 0;
    }

    // 일반 관리자도 관리자 계정 페이지에서 본인 프로필을 수정할 수 있다.
    // 다른 계정에 대한 CRUD 권한은 admin_admins.php에서 super_admin으로 별도 검증한다.
    // 단, 병원 계정(병원 관리자 등)은 관리자 관리 페이지에 접근할 수 없다.
    if ($permission === 'admin_accounts' && check_admin_login()) {
        return !is_hospital_role();
    }

    // 카테고리 관리는 플랫폼 전체에 영향을 주므로 최고관리자만 허용한다.
    if ($permission === 'categories') {
        return (($_SESSION['ad_admin_role'] ?? '') === 'super_admin');
    }

    // 병원 이미지/병원별·의사별 시술 배정 메뉴는 모든 로그인 관리자에게 허용한다.
    // 실제 병원 데이터 범위는 각 페이지에서 fail-closed 방식으로 제한한다.
    $all_admin_pages = [
        'hospital_images',
        'hospital_treatments',
        'doctor_treatments',
        'treatment_packages',
    ];
    if (in_array($permission, $all_admin_pages, true) && check_admin_login()) {
        return true;
    }

    $role = $_SESSION['ad_admin_role'] ?? 'viewer';
    $role_perms = $ADMIN_ROLE_PERMISSIONS[$role] ?? [];

    // super_admin은 무조건 전체 권한
    if (in_array('*', $role_perms)) return true;

    // 관리자별 개별(커스텀) 페이지 권한은 사용하지 않는다. 권한은 역할 기본값으로만 결정된다.
    // (permissions JSON의 'pages' 값은 과거 데이터이며 무시된다.)
    return in_array($permission, $role_perms);
}

/**
 * 병원 계정의 첫 화면. 역할 기본값뿐 아니라 개별 pages 설정도 반영한다.
 * 플랫폼 대시보드로 되돌리지 않아 병원 계정의 리다이렉트 반복을 방지한다.
 * @param mixed $return_url
 */
function admin_login_destination($return_url) {
    if (!is_hospital_role()) return $return_url;
    $page = basename(parse_url($return_url, PHP_URL_PATH) ?: 'dashboard.php');
    if ($page === 'dashboard.php'
        || ($page === 'partner_hospital.php' && !check_permission('partner_hospital'))) {
        return hospital_admin_landing_page() ?? 'dashboard.php';
    }
    return $return_url;
}

/**
 * Where an admin who opens the dashboard goes: the new panel, unless the old one was asked for on purpose (?legacy=1) or the account is a
 * hospital account (those keep their own landing pages). Any other destination is returned as it is.
 */
function admin_next_destination($destination) {
    if (isset($_GET['legacy']) || is_hospital_role()) return $destination;
    $page = basename(parse_url($destination, PHP_URL_PATH) ?: 'dashboard.php');
    return $page === 'dashboard.php' ? '/admin-next' : $destination;
}

function hospital_admin_landing_page() {
    require_once __DIR__ . '/admin_menu_navigation.php';
    $menus = admin_sidebar_menus();
    $pages = [
        'partner_hospital' => 'partner_hospital.php',
        'bookings' => 'admin_bookings.php',
        'reviews' => 'admin_reviews.php',
        'notifications' => 'admin_notifications.php',
        'doctors' => 'admin_doctors.php',
        'hospital_images' => 'admin_hospital_images.php',
    ];
    foreach ($pages as $permission => $url) {
        if (check_permission($permission)
            && admin_menu_contains_page($url, $menus, 'check_permission')) return $url;
    }

    // A permitted but hidden profile page would redirect back to dashboard too.
    if (check_permission('admin_accounts')
        && admin_menu_contains_page('admin_admins.php', $menus, 'check_permission')) return 'admin_admins.php';
    return null;
}

/**
 * 플랫폼 전역 데이터(시술 마스터, 광고 단가, 광고주, 추천 병원 등) 관리 페이지 가드.
 * 병원 계정은 역할 권한(ads, hospitals 등)이 있어도 전역 데이터는 변경할 수 없다 → 403.
 * (메뉴 이동 제한은 GET 만 막으므로 POST 직접 호출로 전역 데이터를 바꾸거나 지울 수 있었다.)
 */
function require_platform_admin_page() {
    if (!check_admin_login() || is_hospital_role()) {
        http_response_code(403);
        header('Content-Type: text/html; charset=UTF-8');
        echo '<!DOCTYPE html><html lang="ko"><meta charset="UTF-8"><title>권한 없음</title><p>플랫폼 관리자만 접근할 수 있는 페이지입니다.</p></html>';
        exit;
    }
}

/**
 * 권한 필수 체크
 * @param mixed $permission
 */
function require_permission($permission) {
    if (!check_permission($permission)) {
        http_response_code(403);
        echo '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>권한 없음</title>';
        echo '<style>body{font-family:sans-serif;text-align:center;padding:80px 20px;background:#f5f7fa;}';
        echo 'h2{color:#333;margin-bottom:12px;}p{color:#666;}a{color:#667eea;}</style></head><body>';
        echo '<h2>접근 권한이 없습니다</h2>';
        echo '<p>이 페이지에 접근할 수 있는 권한이 없습니다.</p>';
        echo '<a href="dashboard.php">대시보드로 돌아가기</a>';
        echo '</body></html>';
        exit;
    }
}

/**
 * 역할 라벨
 * @param mixed $role
 */
function get_role_label($role) {
    global $ADMIN_ROLE_LABELS;
    return $ADMIN_ROLE_LABELS[$role] ?? $role;
}

/**
 * 로그아웃
 */
function admin_logout() {
    $auto_test_cookie_options = [
        'expires' => time() - 42000,
        'secure' => (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
            || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https',
        'httponly' => true,
        'samesite' => 'Strict',
    ];
    setcookie('hms_auto_test_v1', '', $auto_test_cookie_options + ['path' => '/auto-manual-api/api/auto-test']);
    setcookie('hms_auto_test_v2', '', $auto_test_cookie_options + ['path' => '/auto-test-v2-api/api/v2']);

    // SSO 토큰도 폐기한다. 세션만 지우면 dashboard.php 의 admin_login_from_sso() 가
    // 남아 있는 sb_sso_token 으로 즉시 관리자 세션을 다시 만들어 로그아웃이 무력화된다.
    // (그누보드 로그아웃 _sso_on_gnuboard_logout 과 같은 범위의 토큰 유형을 지운다.)
    $sso_token = $_COOKIE['sb_sso_token'] ?? '';
    if (is_string($sso_token) && preg_match('/^[a-f0-9]{64}$/i', $sso_token)) {
        try {
            $db = function_exists('sb_admin_db') ? sb_admin_db() : null;
            $stmt = $db ? mysqli_prepare($db,
                "DELETE FROM sso_tokens WHERE token = ? AND user_type IN ('gnuboard', 'hms', 'admin', 'patient_app_bridge')") : false;
            if ($stmt) {
                mysqli_stmt_bind_param($stmt, 's', $sso_token);
                mysqli_stmt_execute($stmt);
                mysqli_stmt_close($stmt);
            } else {
                error_log('[admin_logout] SSO token revoke skipped: no DB');
            }
        } catch (Throwable $e) {
            error_log('[admin_logout] SSO token revoke failed: ' . get_class($e));
        }
    }
    // 새 로그인(Nest) 세션도 끝낸다. 남겨 두면 다음 요청에서 check_admin_login() 이 그 세션으로 곧바로 다시 로그인시킨다.
    if (sb_nest_login_on()) {
        $nest_hashes = array_filter(array_unique(array(sb_nest_cookie_hash(), (string) ($_SESSION['ad_admin_nest_sid'] ?? ''))));
        $nest_db = function_exists('sb_admin_db') ? sb_admin_db() : null;
        foreach ($nest_hashes as $nest_hash) {
            try {
                $stmt = $nest_db ? mysqli_prepare($nest_db, "UPDATE gangnamunni_admin_sessions SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL") : false;
                if ($stmt) {
                    mysqli_stmt_bind_param($stmt, 's', $nest_hash);
                    mysqli_stmt_execute($stmt);
                    mysqli_stmt_close($stmt);
                }
            } catch (Throwable $e) {
                error_log('[admin_logout] nest session revoke failed: ' . get_class($e));
            }
        }
        setcookie('sb_admin_sid', '', [
            'expires' => time() - 3600,
            'path' => '/',
            'secure' => true,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        unset($_COOKIE['sb_admin_sid']);
    }
    // DB 실패와 무관하게 쿠키는 항상 지운다 → 이 브라우저에서 SSO 자동 재로그인 불가
    setcookie('sb_sso_token', '', [
        'expires' => time() - 3600,
        'path' => '/',
        'secure' => true, // 발급 시(app_login 등)와 같은 속성이어야 덮어써진다
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    unset($_COOKIE['sb_sso_token']);

    $_SESSION = [];
    if (ini_get("session.use_cookies")) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000,
            $params["path"], $params["domain"],
            $params["secure"], $params["httponly"]
        );
    }
    session_destroy();
}
