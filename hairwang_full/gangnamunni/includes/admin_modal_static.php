<script>
// 모달은 우측 상단 X(또는 모달 안의 버튼)로만 닫힌다: 바깥 클릭·ESC로는 닫히지 않는다.
(function () {
    if (!window.bootstrap || !bootstrap.Modal) return;
    bootstrap.Modal.Default.backdrop = 'static';
    bootstrap.Modal.Default.keyboard = false;
    // new bootstrap.Modal(el, {backdrop:true}) 처럼 옵션을 직접 넘겨도 열릴 때 다시 고정한다.
    document.addEventListener('show.bs.modal', function (e) {
        var inst = bootstrap.Modal.getInstance(e.target);
        if (inst && inst._config) {
            inst._config.backdrop = 'static';
            inst._config.keyboard = false;
        }
    });
})();
</script>
