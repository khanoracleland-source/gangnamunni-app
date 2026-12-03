-- 정산 2단계: 병원 계좌로 이체한 금액(B -> C) 기록. 최고관리자가 이니시스에서 이체한 뒤 관리자 화면에 입력한다.
-- 행은 추가만 한다(수정·삭제 없음). 잘못 입력한 이체는 같은 금액의 취소 행(kind = 'reversal', reversal_of = 원래 행)을 추가해 되돌린다.
-- 이체된 합계 = SUM(이체) - SUM(취소). 미정산 = gangnamunni_settlement_moves 의 net_amount 합계 - 이체된 합계.
-- request_id: 한 번의 입력마다 하나(64자리 16진수). 같은 입력을 두 번 보내도 한 번만 기록된다.
-- 여러 번 실행해도 안전하다. 기록은 관리자 API 스위치(ADMIN_SETTLEMENT=1)가 켜져야 시작된다.
CREATE TABLE IF NOT EXISTS gangnamunni_settlement_transfers (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    hospital_id BIGINT UNSIGNED NOT NULL,
    kind ENUM('transfer','reversal') NOT NULL DEFAULT 'transfer',
    amount BIGINT UNSIGNED NOT NULL,
    transferred_on DATE NOT NULL,
    memo VARCHAR(255) NOT NULL DEFAULT '',
    reversal_of BIGINT UNSIGNED DEFAULT NULL,
    request_id CHAR(64) NOT NULL,
    created_by BIGINT UNSIGNED NOT NULL,
    created_by_name VARCHAR(191) NOT NULL DEFAULT '',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_settlement_transfer_request (request_id),
    UNIQUE KEY uq_settlement_transfer_reversal (reversal_of),
    KEY idx_settlement_transfer_hospital_day (hospital_id, transferred_on),
    CONSTRAINT chk_settlement_transfer_amount CHECK (amount > 0),
    CONSTRAINT chk_settlement_transfer_kind CHECK ((kind = 'transfer' AND reversal_of IS NULL) OR (kind = 'reversal' AND reversal_of IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 관리자 API 계정: 읽기 전용은 SELECT, 쓰기 계정은 SELECT·INSERT (UPDATE·DELETE 없음). 쓰기 계정은 gangnamunni_settlement_moves 도 읽는다(settlement_stage.sql).
-- GRANT SELECT ON <DB_NAME>.gangnamunni_settlement_transfers TO 'sb_admin_ro'@'127.0.0.1';
-- GRANT SELECT ON <DB_NAME>.gangnamunni_settlement_transfers TO 'sb_admin_ro'@'localhost';
-- GRANT SELECT, INSERT ON <DB_NAME>.gangnamunni_settlement_transfers TO 'sb_admin_rw'@'127.0.0.1';
-- GRANT SELECT, INSERT ON <DB_NAME>.gangnamunni_settlement_transfers TO 'sb_admin_rw'@'localhost';
-- 병원 이름을 읽기 위해 읽기 전용 계정은 gangnamunni_hospitals 를 이미 읽을 수 있다(결제 화면과 같다).
