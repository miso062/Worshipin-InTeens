// 시트 연결 전에 화면을 확인하기 위한 가상 데이터. 실제 인물이 아닙니다.
window.createDemoApi = function () {
  const names = ["강예시", "김예시", "문예시", "박예시", "서예시", "송예시", "안예시", "유예시", "이예시", "정예시", "최예시", "한예시"];
  const students = names.map((name, i) => ({ id: "D" + i, name, birthday: "", gender: i % 2 ? "여" : "남", grade: ["중1", "중2", "중3", "고1", "고2", "고3"][(i * 5) % 6] }));
  const prayers = ["기말고사 준비를 잘 마칠 수 있도록", "가족이 함께 예배드릴 수 있기를", "새 학년에 좋은 친구를 만나도록", "진로를 두고 지혜를 구합니다"];
  const notes = ["찬양팀에 관심 있음", "다음 달 이사 예정", "수련회 참석 여부 확인 필요"];
  // 한 명은 가장 최근 주일이 생일
  const sun = new Date();
  sun.setDate(sun.getDate() - sun.getDay());
  students.forEach((s, i) => { if (i % 3) s.birthday = i === 5 ? `${sun.getMonth() + 1}-${sun.getDate()}` : `${(i * 5) % 12 + 1}-${(i * 7) % 28 + 1}`; });
  const NOW = 10, records = [];
  // 가장 최근 주일이 10번째 주가 되도록 시작일(월요일)을 맞춤
  const d = new Date();
  d.setDate(d.getDate() - d.getDay() - 6 - 7 * (NOW - 1));
  const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  students.forEach(({ id }, i) => {
    for (let w = 0; w < NOW; w++) {
      if (w === 0 && i % 6 === 4) continue; // 이번 주 미입력
      records.push({
        studentId: id, week: NOW - w,
        status: (i === 2 && w < 3) || (i * 5 + w * 3) % 11 === 0 ? "결석" : "출석",
        prayer: (i + w) % 3 === 0 ? prayers[(i + w) % 4] : "",
        note: (i * 2 + w) % 7 === 0 ? notes[(i + w) % 3] : "",
      });
    }
  });
  const roles = { 1111: "교역자", 2222: "교사" };
  return async function (action, code, data) {
    if (!roles[code]) throw Object.assign(new Error("접속 코드가 맞지 않습니다. 코드를 다시 확인해 주세요."), { auth: true });
    if (action === "load") {
      const weeks = Array.from({ length: NOW + 1 }, (_, i) => i + 1);
      return structuredClone({ role: roles[code], start, weeks, students, records });
    }
    if (action === "addStudent") {
      if (!data.allowSameName && students.some((s) => s.name === data.name)) throw Object.assign(new Error("같은 이름의 학생이 이미 있습니다."), { sameName: true });
      const student = { id: "N" + students.length, name: data.name, birthday: "", gender: "", grade: "" };
      students.push(student);
      return { student: { ...student } };
    }
    if (action === "removeStudent") {
      students.splice(students.findIndex((s) => s.id === data.studentId), 1);
      return {};
    }
    if (action === "profiles") {
      data.items.forEach(({ studentId, ...p }) => Object.assign(students.find((s) => s.id === studentId), p));
      return {};
    }
    let r = records.find((x) => x.studentId === data.studentId && x.week === data.week);
    if (!r) records.push((r = { studentId: data.studentId, week: data.week, status: "", prayer: "", note: "" }));
    Object.assign(r, data.patch);
    return { record: { ...r } };
  };
};
