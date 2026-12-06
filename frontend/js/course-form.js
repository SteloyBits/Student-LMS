
const form = document.getElementById("createCourseForm");
const message = document.getElementById("message");

form.addEventListener("submit", function(event) {
    event.preventDefault();

    const courses = JSON.parse(localStorage.getItem("courses")) || [];

    const newCourse = {
        id: Date.now(),
        title: document.getElementById("title").value,
        description: document.getElementById("description").value,
        category: document.getElementById("category").value,
        materials: document.getElementById("materials").value
            .split("\n")
            .filter(item => item.trim() !== ""),
        completedMaterials: [],
        progress: 0
    };

    courses.push(newCourse);

    localStorage.setItem("courses", JSON.stringify(courses));

    message.textContent = "Course created successfully!";

    form.reset();

    setTimeout(() => {
        window.location.href = "dashboard.html";
    }, 1500);
});
