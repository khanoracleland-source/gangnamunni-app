-- 정산 1단계: 요율 기간(적용 종료일)과 보류(A) -> 정산 대기(B) 이동 기록.
-- 여러 번 실행해도 안전하다. 기록은 관리자 API 스위치(ADMIN_SETTLEMENT=1)가 켜져야 시작된다.
-- 1) 요율 행에 확정 종료일(valid_until)을 둔다. NULL = 종료일 없음(계속 확정). 새 요율은 그 다음 날부터 적용된다.
ALTER TABLE gangnamunni_payment_fee_rates
    ADD COLUMN IF NOT EXISTS valid_until DATE DEFAULT NULL
        COMMENT '확정된 적용 종료일 (NULL = 종료일 없음)' AFTER effective_from;

-- 2) 시술 완료분이 B로 넘어가는 순간의 요율과 수수료를 결제당 한 번 기록한다. 이후 요율이 바뀌어도 이 값은 변하지 않는다.
--    moved_on = 이동한 서울 날짜(요율 선택 날짜). rate_confirmed = 그 날짜가 요율의 확정 기간 안이었는가.
--    net_amount = paid_amount - fee_amount + points_amount (병원이 받을 금액).
CREATE TABLE IF NOT EXISTS gangnamunni_settlement_moves (
    payment_id BIGINT UNSIGNED NOT NULL,
    hospital_id BIGINT UNSIGNED NOT NULL,
    moved_on DATE NOT NULL,
    moved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    pay_method ENUM('card','bank_transfer') NOT NULL,
    fee_rate_bp SMALLINT UNSIGNED NOT NULL,
    rate_confirmed TINYINT(1) NOT NULL DEFAULT 1,
    paid_amount BIGINT UNSIGNED NOT NULL,
    fee_amount BIGINT UNSIGNED NOT NULL,
    points_amount BIGINT UNSIGNED NOT NULL DEFAULT 0,
    net_amount BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (payment_id),
    KEY idx_settlement_move_hospital_day (hospital_id, moved_on),
    CONSTRAINT chk_settlement_move_fee CHECK (fee_rate_bp <= 10000 AND fee_amount <= paid_amount)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 관리자 API 계정(자리표시자는 seoulbeauty-admin-api/deploy/README.md 와 같다): 읽기 전용은 SELECT, 쓰기 계정(야간 이동 작업)은 SELECT·INSERT (UPDATE·DELETE 없음).
-- GRANT SELECT ON <DB_NAME>.gangnamunni_settlement_moves TO 'sb_admin_ro'@'127.0.0.1';
-- GRANT SELECT ON <DB_NAME>.gangnamunni_settlement_moves TO 'sb_admin_ro'@'localhost';
-- GRANT SELECT, INSERT ON <DB_NAME>.gangnamunni_settlement_moves TO 'sb_admin_rw'@'127.0.0.1';
-- GRANT SELECT, INSERT ON <DB_NAME>.gangnamunni_settlement_moves TO 'sb_admin_rw'@'localhost';
