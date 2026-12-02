-- 하안면부 턱 관련 부위 이름 변경 (body_parts_20261125.sql 을 이미 실행한 DB 용). 실행 전 DB 백업.
--   '턱끝 (무턱)'      -> '무턱'
--   '사각턱 (턱 근육)' -> '턱끝'
--   '자갈턱'           -> 순서만 맞춤 (턱끝 50, 무턱 60, 자갈턱 70)
-- 이름은 UNIQUE 이므로 아래 순서를 지켜야 한다 (무턱 먼저, 그다음 턱끝).
-- 이 파일은 body_parts_20261125.sql(수정본)보다 먼저 실행한다. 순서가 바뀌면 신규 이름이 중복 행으로 들어간다.
START TRANSACTION;
UPDATE gangnamunni_body_parts SET name = '무턱', sort_order = 60 WHERE name = '턱끝 (무턱)';
UPDATE gangnamunni_body_parts SET name = '턱끝', sort_order = 50 WHERE name = '사각턱 (턱 근육)';
UPDATE gangnamunni_body_parts SET sort_order = 70 WHERE name = '자갈턱';
COMMIT;

-- (선택, 기본 꺼짐) 이미 저장된 가격 옵션의 body_part 값도 새 이름으로 바꾸려면 주석을 풀고 실행한다.
-- 값은 '||' 로 이어져 있으므로 '||' 로 감싼 뒤 정확히 일치하는 항목만 바꾼다. 위 두 줄과 같은 순서를 지킨다.
-- UPDATE gangnamunni_hospital_treatment_prices
--    SET body_part = TRIM(BOTH '|' FROM REPLACE(CONCAT('||', body_part, '||'), '||턱끝 (무턱)||', '||무턱||'))
--  WHERE FIND_IN_SET('턱끝 (무턱)', REPLACE(body_part, '||', ',')) > 0;
-- UPDATE gangnamunni_hospital_treatment_prices
--    SET body_part = TRIM(BOTH '|' FROM REPLACE(CONCAT('||', body_part, '||'), '||사각턱 (턱 근육)||', '||턱끝||'))
--  WHERE FIND_IN_SET('사각턱 (턱 근육)', REPLACE(body_part, '||', ',')) > 0;
