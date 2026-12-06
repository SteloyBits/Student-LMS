
const courseList = document.getElementById("courseList");
const courseForm = document.getElementById("courseForm");
const searchCourse = document.getElementById("searchCourse");

let courses = JSON.parse(localStorage.getItem("courses")) || [
    {
        id: 1,
        title: "HTML and CSS",
        description: "Learn to build beautiful websites from scratch.",
        category: "Frontend Development",
        progress: 0
        
    },
    {
        id: 2,
        title: "JavaScript",
        description: "Learn programming and make websites interactive.",
        category: "Programming",
        progress: 0
    },
    {
        id: 3,
        title: "Python Programming",
        description: "Discover programming using Python.",
        category: "Backend Development",
        progress: 0
    }
];

function saveCourses() {
    localStorage.setItem("courses", JSON.stringify(courses));
}

function displayCourses(courseData = courses) {
    courseList.innerHTML = "";

    courseData.forEach(course => {
        courseList.innerHTML += `
            <div class="course-card">
                <div class="course-icon">📚</div>
                <h3>${course.title}</h3>
                <p>${course.description}</p>
                <p><strong>Category:</strong> ${course.category}</p>

                <div class="progress-bar">
                    <div class="progress"
                        style="width: ${course.progress}%">
                    </div>
                </div>

                <p>${course.progress}% completed</p>

                <button onclick="updateProgress(${course.id})">
                    Continue Learning
                </button>
            </div>
        `;
    });

    updateStats();
}

function updateStats() {
    document.getElementById("totalCourses").textContent =
        courses.length;

    const completed = courses.filter(
        course => course.progress === 100
    ).length;

    document.getElementById("completedCourses").textContent =
        completed;

    const totalProgress = courses.length
        ? Math.round(
            courses.reduce((sum, course) =>
                sum + course.progress, 0
            ) / courses.length
        )
        : 0;

    document.getElementById("learningProgress").textContent =
        totalProgress + "%";
}

courseForm.addEventListener("submit", function(event) {
    event.preventDefault();

    const newCourse = {
        id: Date.now(),
        title: document.getElementById("courseTitle").value,
        description: document.getElementById("courseDescription").value,
        category: document.getElementById("courseCategory").value,
        progress: 0
    };
    

    courses.push(newCourse);

    saveCourses();
    displayCourses();

    courseForm.reset();

    document.getElementById("message").textContent =
        "Course added successfully!";
        <button onclick="viewCourse(${course.id})">
    View Course Details
</button>
});

searchCourse.addEventListener("input", function() {
    const search = searchCourse.value.toLowerCase();

    const filteredCourses = courses.filter(course =>
        course.title.toLowerCase().includes(search) ||
        course.category.toLowerCase().includes(search)
    );

    displayCourses(filteredCourses);
});

function updateProgress(id) {
    const course = courses.find(course => course.id === id);

    if (course) {
        course.progress = Math.min(course.progress + 25, 100);

        saveCourses();
        displayCourses();
    }
}

displayCourses();
function viewCourse(id) {
    window.location.href = `course-details.html?id=${id}`;
}