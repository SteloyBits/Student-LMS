
const courses = JSON.parse(localStorage.getItem("courses")) || [];

const courseId = Number(
    new URLSearchParams(window.location.search).get("id")
);

const course = courses.find(item => item.id === courseId);

const materialsList = document.getElementById("materialsList");

if (course) {
    document.getElementById("courseTitle").textContent =
        course.title;

    document.getElementById("courseDescription").textContent =
        course.description;

    renderMaterials();
} else {
    document.getElementById("courseTitle").textContent =
        "Course Not Found";

    materialsList.textContent =
        "Please return to the dashboard and select a course.";
}

function renderMaterials() {
    materialsList.innerHTML = "";

    if (!course.materials) {
        course.materials = [
            "Introduction to the Course",
            "Understanding the Basics",
            "Practical Exercises",
            "Final Assessment"
        ];
    }

    course.materials.forEach((material, index) => {
        const completed = course.completedMaterials?.includes(index);

        materialsList.innerHTML += `
            <div class="course-card">
                <h3>${material}</h3>
                <p>${completed ? "Completed ✅" : "Not Completed"}</p>

                <button onclick="completeMaterial(${index})">
                    ${completed ? "Completed" : "Mark as Completed"}
                </button>
            </div>
        `;
    });

    updateProgress();
}

function completeMaterial(index) {
    if (!course.completedMaterials) {
        course.completedMaterials = [];
    }

    if (!course.completedMaterials.includes(index)) {
        course.completedMaterials.push(index);
    }

    localStorage.setItem("courses", JSON.stringify(courses));

    renderMaterials();
}

function updateProgress() {
    const total = course.materials.length;
    const completed = course.completedMaterials?.length || 0;

    const progress = Math.round((completed / total) * 100);

    document.getElementById("progressBar").style.width =
        progress + "%";

    document.getElementById("progressText").textContent =
        progress + "% Completed";

    course.progress = progress;

    localStorage.setItem("courses", JSON.stringify(courses));
}
